/**
 * Factuurmails vanzelf naar het bonnenkistje (besluit Mathijs 25-12-2026).
 *
 * Klaarzetten, niet goedkeuren: een bon telt pas mee in de btw-aangifte nadat Mathijs hem heeft nagekeken.
 * De mail zelf blijft staan zoals hij stond en er verandert niets in Gmail of aan de voorraad. Alleen als hij er zelf
 * iets mee moet terwijl de mail al dicht is, gaat die weer open.
 * Eerst gratis kijken wat voor papier het is; alleen een factuur die nog niet gelezen is kost geld.
 * De uitkomst staat bij de mail in factuur_uitlezing.kistje, ook als het niet lukte.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { BonUitkomst } from '@/lib/souschef/bonServer';
import type { Stap, Uitlezing } from '@/lib/souschef/bon';
import { isDrankfactuur } from '@/lib/kantoor/poortwachter';
import { laadAfzenders } from '@/lib/kantoor/poortwachterServer';
import { isTestwerk } from '@/lib/kantoor/testwerk';
import { alles, type Antwoord } from '@/lib/alles';
import { formatEur } from '@/lib/format';
import { factuurVelden, kiesFactuurBijlagen } from './factuur';
import { isDuidelijkFactuur, soortDocument, vraagtOmGeld, WAAROM_NIET } from './soortDocument';
import { prioriteit } from './sorteer';
import { isInhaalmail, terugkijkVanaf } from './terugkijken';

/** Zoveel nieuwe (betaalde) lezingen per ronde. De rest komt de volgende ochtend. Hoe ver hij terugkijkt staat in terugkijken.ts. */
export const MAX_LEZINGEN = 10;
/** Een storing (Gmail of de AI even weg) krijgt één nieuwe kans. */
export const MAX_POGINGEN = 2;

export interface KistjeStand { uitslag: 'in_kistje' | 'niet' | 'fout'; op: string; pogingen: number; bonIds: number[]; reden: string | null; /** Er wacht een bestand dat hij er zelf bij kan zetten, ook als een ander er al in staat. */ keuze?: boolean; /** Er zit een creditfactuur bij; die komt er nooit als uitgave in. */ credit?: boolean }
export interface Bestand { naam: string; soort: string; bytes: Buffer | null }
export interface KistjeHulp {
    bestanden(gmailId: string): Promise<Bestand[]>;
    /** De tekstlaag van een pdf; null als die er niet is. */
    tekst(bytes: Buffer): Promise<string | null>;
    hash(bytes: Buffer): string;
    lees(dataUrl: string, naam: string): Promise<Stap>;
    bewaar(uitlezing: Uitlezing, dataUrl: string, naam: string): Promise<BonUitkomst>;
    /** null = er mag betaald gelezen worden, anders waarom niet. */
    magLezen(): Promise<string | null>;
}
export interface KistjeUit { bekeken: number; inKistje: number; niet: number; fout: number; gelezen: number; wacht: number; gestopt: string | null; /** Per mail met een storing: welke en waarom. Voor het logboek. */ fouten: string[] }

type Eerder = (Partial<Uitlezing> & { al_in_kistje?: boolean; bon_id?: number | null; kistje?: KistjeStand }) | null;
interface Mail { id: string; gmail_id: string; onderwerp: string; van_naam: string | null; van_email: string; map: string; heeft_bijlage: boolean; van_mij: boolean; leverancier_id: number | null; factuur_gelezen_at: string | null; factuur_uitlezing: Eerder; status: string; afgehandeld_hoe: string | null; ontvangen_at: string; created_at?: string | null }
/**
 * Wat hij zelf moet doen als een factuur er niet vanzelf in kan. Zonder dit is er niets te doen (een herinnering, een
 * bon die er al staat). `dubbel`: alleen hij weet of het dezelfde aankoop is. `probleem`: wel een factuur, maar hier
 * komt de app niet uit. `twijfel`: misschien geen factuur; telt niet als de echte factuur uit die mail er al in staat.
 */
type Zelf = 'dubbel' | 'probleem' | 'twijfel';
type Los = { in: number | null; nakijken: string[] } | { niet: string; zelf?: Zelf; credit?: true } | { fout: string } | { wacht: string };

const DAG = 86_400_000;
/** Een orderbevestiging of proforma heeft vaak een andere datum dan de factuur die volgt. Een abonnement komt pas na een maand terug. */
const DICHTBIJ_DAGEN = 14;
const lang = (datum: string) => new Date(`${datum}T12:00:00Z`).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', timeZone: 'UTC' });

/** Bedrijfsnaam zonder hoofdletters, leestekens en rechtsvorm, om te vergelijken. */
const kaal = (naam: string | null | undefined) => (naam ?? '').toLowerCase().replace(/&|\band\b/g, ' en ').replace(/\bb\.?\s?v\b\.?|\bv\.?o\.?f\b\.?/g, '').replace(/[^a-z0-9]/g, '');

/** Is dit dezelfde naam, of zit de ene in de andere ("Voorbeeld" en "Voorbeeld Catering")? Heel korte namen alleen als ze precies gelijk zijn. */
const zelfdeNaam = (a: string, b: string) => a === b || (Math.min(a.length, b.length) >= 5 && (a.includes(b) || b.includes(a)));

/** Zijn eigen bedrijfsnaam, om te zien of een "leverancier" hijzelf is. */
async function eigenNaam(sb: SupabaseClient, orgId: string): Promise<string> {
    const { data, error } = await sb.from('settings').select('bedrijfsnaam').eq('organization_id', orgId).limit(1);
    if (error) throw new Error(`Instellingen lezen: ${error.message}`);
    return kaal((data?.[0] as { bedrijfsnaam?: string | null } | undefined)?.bedrijfsnaam);
}

/** Staat precies dit bestand al in het kistje? */
async function zelfdeBestand(sb: SupabaseClient, orgId: string, hash: string): Promise<number | null> {
    const { data, error } = await sb.from('bonnen').select('id').eq('organization_id', orgId).eq('image_hash', hash).limit(1);
    if (error) throw new Error(`Bonnenkistje lezen: ${error.message}`);
    return data?.length ? Number(data[0].id) : null;
}

/** Een ander papier met precies hetzelfde bedrag: van dezelfde dag, of zo dichtbij dat het dezelfde aankoop kan zijn. `eigen`: bonnen uit deze mail zelf. */
async function zelfdeBedrag(sb: SupabaseClient, orgId: string, v: { datum: string; cents: number; leverancierId: number | null }, eigen: (number | null)[]): Promise<Los | null> {
    const { data, error } = await sb.from('bonnen').select('id, datum, leverancier_id').eq('organization_id', orgId).eq('totaal_bedrag', v.cents / 100).order('id', { ascending: false }).limit(200);
    if (error) throw new Error(`Bonnenkistje lezen: ${error.message}`);
    const bonnen = (data ?? []) as { id: number; datum: string | null; leverancier_id: number | null }[];
    const bedrag = formatEur(v.cents / 100);
    const dieDag = bonnen.filter((b) => b.datum === v.datum);
    /* Alleen als we van allebei de leverancier kennen, weten we dat het een ander is. */
    if (dieDag.some((b) => !b.leverancier_id || !v.leverancierId || Number(b.leverancier_id) === v.leverancierId)) return { niet: `Er staat al een bon van ${bedrag} van die dag in het kistje.` };
    if (dieDag.length) return { niet: `Er staat al een bon van ${bedrag} van die dag in het kistje, van een andere leverancier. Is dit een andere aankoop? Zet hem er dan zelf bij.`, zelf: 'dubbel' };
    const bijna = bonnen.find((b) => !eigen.includes(Number(b.id)) && (!b.datum || Math.abs(Date.parse(b.datum) - Date.parse(v.datum)) <= DICHTBIJ_DAGEN * DAG));
    if (!bijna) return null;
    return { niet: `Er staat al een bon van ${bedrag} ${bijna.datum ? `van ${lang(bijna.datum)}` : 'zonder datum'} in het kistje. Is dit een andere aankoop? Zet hem er dan zelf bij.`, zelf: 'dubbel' };
}

export async function draaiKistje(sb: SupabaseClient, hulp: KistjeHulp, o: { userId: string; orgId: string; nu?: Date; tijdOp?: () => boolean; maxLezingen?: number; alleenMail?: string }): Promise<KistjeUit> {
    const nu = o.nu ?? new Date();
    const uit: KistjeUit = { bekeken: 0, inKistje: 0, niet: 0, fout: 0, gelezen: 0, wacht: 0, gestopt: null, fouten: [] };
    const { data, error } = await alles<Mail>((van, tot) => {
        const vraag = sb.from('mail_berichten')
            .select('id, gmail_id, onderwerp, van_naam, van_email, map, heeft_bijlage, van_mij, leverancier_id, factuur_gelezen_at, factuur_uitlezing, status, afgehandeld_hoe, ontvangen_at, created_at')
            .eq('user_id', o.userId).eq('organization_id', o.orgId).eq('heeft_bijlage', true).eq('van_mij', false)
            .in('map', ['facturen', 'vragen', 'overig']).gte('ontvangen_at', terugkijkVanaf(nu).toISOString());
        return (o.alleenMail ? vraag.eq('id', o.alleenMail) : vraag).order('id', { ascending: true }).range(van, tot) as unknown as Antwoord<Mail>;
    });
    if (error) throw new Error(`Factuurmails lezen: ${error.message}`);

    /* Buiten het mapje facturen alleen leveranciers die we kennen: een klant die onze eigen factuur terugmailt hoort hier niet. */
    const afzenders = await laadAfzenders(sb, o.orgId);
    const ik = await eigenNaam(sb, o.orgId);
    /* Teruggehaalde mail ging zonder AI naar Overig als "factuur" niet in het onderwerp stond. Daar beslist de pdf zelf. */
    const uitOverig = (m: Mail) => m.map === 'overig' && m.afgehandeld_hoe === 'voor_start' && isInhaalmail(m);
    const mails = data.filter((m) => !isTestwerk(m.onderwerp)
        && (m.map === 'facturen' || uitOverig(m) || (/factuur/i.test(m.onderwerp) && isDrankfactuur({ ...m, organization_id: o.orgId, map: 'facturen' }, afzenders)))
        && !(m.factuur_uitlezing?.kistje && (m.factuur_uitlezing.kistje.uitslag !== 'fout' || m.factuur_uitlezing.kistje.pogingen >= MAX_POGINGEN)))
        /* Oudste eerst, maar wat later is teruggehaald sluit achteraan: een factuur van gisteren hoeft niet te wachten op die van oktober. */
        .sort((a, b) => Number(isInhaalmail(a)) - Number(isInhaalmail(b)) || Date.parse(a.ontvangen_at) - Date.parse(b.ontvangen_at));

    const max = o.maxLezingen ?? MAX_LEZINGEN;
    /** Er mag vandaag niet meer betaald gelezen worden. Dan haalt hij de rest ook niet eerst uit Gmail. */
    let dicht: string | null = null;
    const vol = `meer dan ${max} nieuwe facturen in één ronde`;
    for (const m of mails) {
        if (o.tijdOp?.()) { uit.wacht++; uit.gestopt ??= 'de tijd voor deze ronde is op'; continue; }
        const oud = m.factuur_uitlezing;
        if (dicht && !oud?.bon_preview) { uit.wacht++; uit.gestopt ??= dicht; continue; }
        uit.bekeken++;
        let wordtFactuur = false;
        let nieuw: Eerder = oud;
        let velden: Record<string, unknown> = {};
        const los: Los[] = [];

        const eenBestand = async (b: Bestand, eerste: boolean): Promise<Los> => {
            const tekst = b.bytes && b.soort === 'application/pdf' ? await hulp.tekst(b.bytes) : null;
            const soort = soortDocument({ tekst, naam: b.naam, onderwerp: m.onderwerp });
            if (uitOverig(m)) {
                const duidelijk = isDuidelijkFactuur({ tekst, naam: b.naam });
                if (!duidelijk && !(tekst && vraagtOmGeld(tekst))) return { niet: WAAROM_NIET.onbekend };
                if (soort === 'factuur' || soort === 'credit' || soort === 'misschien_credit' || soort === 'onbekend') wordtFactuur = true;
                /* Er staat een bedrag om te betalen op, maar het noemt zich geen factuur: dat ziet hij in één blik, en lezen kost geld. */
                if (!duidelijk && (soort === 'factuur' || soort === 'onbekend')) return { niet: WAAROM_NIET.onbekend, zelf: 'twijfel' };
            }
            if (soort === 'credit') return { niet: WAAROM_NIET.credit, zelf: 'probleem', credit: true };
            if (soort === 'misschien_credit') return { niet: WAAROM_NIET.misschien_credit, zelf: 'probleem' };
            /* Zonder leesbare tekst (een scan) weten we niet of het om geld gaat. */
            if (soort !== 'factuur') return { niet: WAAROM_NIET[soort], zelf: soort === 'onbekend' && (!tekst?.trim() || vraagtOmGeld(tekst)) ? 'twijfel' : undefined };
            if (!b.bytes) return { niet: `${b.naam} is te groot of niet op te halen.`, zelf: 'probleem' };
            const hash = hulp.hash(b.bytes);
            const er = await zelfdeBestand(sb, o.orgId, hash);
            if (er !== null) return { in: er, nakijken: [] };

            const url = `data:${b.soort};base64,${b.bytes.toString('base64')}`;
            let u = oud?.bon_preview && oud.image_hash === hash ? (oud as Uitlezing) : null;
            if (!u) {
                if (uit.gelezen >= max) dicht ??= vol;
                dicht ??= await hulp.magLezen();
                if (dicht) return { wacht: dicht };
                if (++uit.gelezen >= max) dicht = vol;
                const stap = await hulp.lees(url, b.naam);
                /* Gelezen, maar geen factuur of niet te lezen: dat is nakijkwerk voor Mathijs, geen storing. Nog eens betaald lezen geeft hetzelfde. */
                if (stap.soort === 'fout') return stap.geenBon ? { niet: stap.fout, zelf: 'twijfel' } : { fout: stap.fout };
                if (stap.soort === 'klaar') return { in: stap.kaart.bonId, nakijken: [] };
                u = stap.extract;
                if (eerste) {
                    const v = factuurVelden(u);
                    nieuw = u;
                    velden = { factuur_bedrag_cents: v.bedragCents, factuur_datum: v.datum };
                }
            }
            /* Dan is het zijn eigen verkoopfactuur, of de lezer zag de geadresseerde voor de afzender aan. Geen van beide mag als uitgave tellen. */
            if (ik && zelfdeNaam(kaal(u.bon_preview.leverancier_naam), ik)) return { niet: 'Als afzender van deze factuur lees ik je eigen bedrijf. Is het toch een factuur van een leverancier? Zet hem er dan zelf bij.', zelf: 'probleem' };
            const v = factuurVelden(u);
            if (v.bedragCents === null) return { niet: 'Ik vind geen bedrag op deze factuur.', zelf: 'probleem' };
            if (v.datum === null) return { niet: 'Ik vind geen datum op deze factuur.', zelf: 'probleem' };
            const dubbel = await zelfdeBedrag(sb, o.orgId, { datum: v.datum, cents: v.bedragCents, leverancierId: u.bon_preview.leverancier_id ?? null }, los.flatMap((l) => ('in' in l ? [l.in] : [])));
            if (dubbel) return dubbel;
            const r = await hulp.bewaar(u, url, b.naam);
            return r.soort === 'fout' ? { fout: r.fout } : { in: r.kaart.bonId, nakijken: r.kaart.nakijken };
        };

        try {
            const bestanden = kiesFactuurBijlagen(await hulp.bestanden(m.gmail_id));
            if (!bestanden.length) los.push({ niet: 'Er zit geen pdf of foto bij deze mail.', zelf: 'twijfel' });
            for (const [i, b] of bestanden.entries()) los.push(await eenBestand(b, i === 0));
        } catch (e) {
            console.error('[mail/kistje]', m.id, e instanceof Error ? e.message : e);
            los.push({ fout: 'Het ophalen of bewaren lukte niet.' });
        }

        const erin = los.flatMap((l) => ('in' in l ? [l] : []));
        const wacht = los.find((l) => 'wacht' in l);
        const fout = los.find((l) => 'fout' in l);
        const zelf = new Set(los.map((l) => ('niet' in l ? l.zelf : undefined)));
        const credit = los.some((l) => 'credit' in l);
        const keuze = los.some((l) => 'niet' in l && !l.credit && (l.zelf === 'dubbel' || l.zelf === 'probleem'));
        const alleenCredit = credit && !keuze && !erin.length;
        const uitslag = fout ? 'fout' as const : erin.length ? 'in_kistje' as const : 'niet' as const;
        /* Moet er nog een bestand wachten, dan is de mail niet klaar: morgen verder. Wat er al in staat herkent hij dan aan het bestand. */
        const kistje: KistjeStand | undefined = wacht ? undefined : {
            uitslag, op: nu.toISOString(), pogingen: (oud?.kistje?.pogingen ?? 0) + 1,
            bonIds: erin.flatMap((l) => (l.in === null ? [] : [l.in])),
            reden: [...new Set(los.flatMap((l) => ('fout' in l ? [l.fout] : 'niet' in l ? [l.niet] : 'in' in l ? l.nakijken : [])))].join(' ') || null,
            ...(keuze ? { keuze: true } : {}), ...(credit ? { credit: true } : {}),
        };
        if (wacht && 'wacht' in wacht) { uit.wacht++; uit.gestopt ??= wacht.wacht; }
        else uit[uitslag === 'in_kistje' ? 'inKistje' : uitslag]++;
        if (!wacht && fout && 'fout' in fout) uit.fouten.push(`mail ${m.id}: ${fout.fout}`);
        if (!kistje && nieuw === oud) continue;
        /* Mail van vóór de start ging vanzelf dicht en valt dus niet op. Moet Mathijs er zelf iets mee, dan komt hij alsnog bij de wachtende mail. */
        const vanzelfDicht = m.afgehandeld_hoe === 'voor_start';
        const vastgelopen = uitslag === 'fout' ? !!kistje && kistje.pogingen >= MAX_POGINGEN : zelf.has('probleem') || (zelf.has('twijfel') && !erin.length);
        const weerOpen = !!kistje && m.status === 'afgehandeld' && (zelf.has('dubbel') || (vanzelfDicht && vastgelopen));
        const op = await sb.from('mail_berichten').update({
            ...velden, /* Las het mailscherm hem al als gewoon bedrag, dan klopt dat bedrag niet. */ ...(alleenCredit ? { factuur_bedrag_cents: null, factuur_datum: null } : {}), factuur_uitlezing: { ...(nieuw ?? {}), ...(kistje ? { kistje } : {}) },
            /* Alleen als er echt gelezen is: anders laat het mailscherm hem voortaan met rust zonder bedrag. Een creditfactuur hoeft het niet te lezen. */
            ...(nieuw !== oud || (alleenCredit && kistje) ? { factuur_gelezen_at: nu.toISOString() } : {}), updated_at: nu.toISOString(),
            ...(wordtFactuur ? { map: 'facturen', map_reden: 'In Facturen omdat: de pdf is een factuur', prio: prioriteit('facturen') } : {}),
            ...(weerOpen ? { status: 'open', afgehandeld_at: null, afgehandeld_hoe: null } : {}),
        }).eq('id', m.id).eq('user_id', o.userId);
        if (op.error) throw new Error(`Uitkomst bewaren: ${op.error.message}`);
    }
    return uit;
}
