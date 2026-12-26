/**
 * Factuurmails vanzelf naar het bonnenkistje (besluit Mathijs 25-12-2026).
 *
 * Klaarzetten, niet goedkeuren: een bon telt pas mee in de btw-aangifte nadat Mathijs hem heeft nagekeken.
 * De mail zelf blijft open staan en er verandert niets in Gmail of aan de voorraad.
 * Eerst gratis kijken wat voor papier het is; alleen een factuur die nog niet gelezen is kost geld.
 * De uitkomst staat bij de mail in factuur_uitlezing.kistje, ook als het niet lukte.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { BonUitkomst } from '@/lib/souschef/bonServer';
import type { Stap, Uitlezing } from '@/lib/souschef/bon';
import { isDrankfactuur } from '@/lib/kantoor/poortwachter';
import { laadAfzenders } from '@/lib/kantoor/poortwachterServer';
import { isTestwerk } from '@/lib/kantoor/testwerk';
import { formatEur } from '@/lib/format';
import { factuurVelden, kiesFactuurBijlagen } from './factuur';
import { soortDocument, WAAROM_NIET } from './soortDocument';

/** Zo ver kijkt hij terug, en zoveel nieuwe (betaalde) lezingen per ronde. De rest komt de volgende ochtend. */
export const DAGEN = 45;
export const MAX_LEZINGEN = 10;
/** Een storing (Gmail of de AI even weg) krijgt één nieuwe kans. */
export const MAX_POGINGEN = 2;

export interface KistjeStand { uitslag: 'in_kistje' | 'niet' | 'fout'; op: string; pogingen: number; bonIds: number[]; reden: string | null }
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
interface Mail { id: string; gmail_id: string; onderwerp: string; van_naam: string | null; van_email: string; map: string; heeft_bijlage: boolean; van_mij: boolean; leverancier_id: number | null; factuur_gelezen_at: string | null; factuur_uitlezing: Eerder }
type Los = { in: number | null; nakijken: string[] } | { niet: string } | { fout: string } | { wacht: string };

/** Er staat al zo'n bon in het kistje: hetzelfde bestand, of dezelfde datum met precies hetzelfde bedrag. */
async function alInKistje(sb: SupabaseClient, orgId: string, hash: string, v?: { datum: string; cents: number }): Promise<{ id: number; zelfde: boolean } | null> {
    const zoek = () => sb.from('bonnen').select('id').eq('organization_id', orgId);
    const een = await zoek().eq('image_hash', hash).limit(1);
    if (een.error) throw new Error(`Bonnenkistje lezen: ${een.error.message}`);
    if (een.data?.length) return { id: Number(een.data[0].id), zelfde: true };
    if (!v) return null;
    const twee = await zoek().eq('datum', v.datum).eq('totaal_bedrag', v.cents / 100).limit(1);
    if (twee.error) throw new Error(`Bonnenkistje lezen: ${twee.error.message}`);
    return twee.data?.length ? { id: Number(twee.data[0].id), zelfde: false } : null;
}

export async function draaiKistje(sb: SupabaseClient, hulp: KistjeHulp, o: { userId: string; orgId: string; nu?: Date; tijdOp?: () => boolean; maxLezingen?: number; alleenMail?: string }): Promise<KistjeUit> {
    const nu = o.nu ?? new Date();
    const uit: KistjeUit = { bekeken: 0, inKistje: 0, niet: 0, fout: 0, gelezen: 0, wacht: 0, gestopt: null, fouten: [] };
    let vraag = sb.from('mail_berichten')
        .select('id, gmail_id, onderwerp, van_naam, van_email, map, heeft_bijlage, van_mij, leverancier_id, factuur_gelezen_at, factuur_uitlezing')
        .eq('user_id', o.userId).eq('organization_id', o.orgId).eq('heeft_bijlage', true).eq('van_mij', false)
        .in('map', ['facturen', 'vragen', 'overig']).gte('ontvangen_at', new Date(nu.getTime() - DAGEN * 86_400_000).toISOString());
    if (o.alleenMail) vraag = vraag.eq('id', o.alleenMail);
    const { data, error } = await vraag.order('ontvangen_at', { ascending: true }).limit(500);
    if (error) throw new Error(`Factuurmails lezen: ${error.message}`);

    /* Buiten het mapje facturen alleen leveranciers die we kennen: een klant die onze eigen factuur terugmailt hoort hier niet. */
    const afzenders = await laadAfzenders(sb, o.orgId);
    const mails = ((data ?? []) as unknown as Mail[]).filter((m) => !isTestwerk(m.onderwerp)
        && (m.map === 'facturen' || (/factuur/i.test(m.onderwerp) && isDrankfactuur({ ...m, organization_id: o.orgId, map: 'facturen' }, afzenders)))
        && !(m.factuur_uitlezing?.kistje && (m.factuur_uitlezing.kistje.uitslag !== 'fout' || m.factuur_uitlezing.kistje.pogingen >= MAX_POGINGEN)));

    const max = o.maxLezingen ?? MAX_LEZINGEN;
    for (const m of mails) {
        if (o.tijdOp?.()) { uit.wacht++; uit.gestopt ??= 'de tijd voor deze ronde is op'; continue; }
        uit.bekeken++;
        const oud = m.factuur_uitlezing;
        let nieuw: Eerder = oud;
        let velden: Record<string, unknown> = {};
        const los: Los[] = [];

        const eenBestand = async (b: Bestand, eerste: boolean): Promise<Los> => {
            if (!b.bytes) return { niet: `${b.naam} is te groot of niet op te halen.` };
            const soort = soortDocument({ tekst: b.soort === 'application/pdf' ? await hulp.tekst(b.bytes) : null, naam: b.naam, onderwerp: m.onderwerp });
            if (soort !== 'factuur') return { niet: WAAROM_NIET[soort] };
            const hash = hulp.hash(b.bytes);
            const er = await alInKistje(sb, o.orgId, hash);
            if (er) return { in: er.id, nakijken: [] };

            const url = `data:${b.soort};base64,${b.bytes.toString('base64')}`;
            let u = oud?.bon_preview && oud.image_hash === hash ? (oud as Uitlezing) : null;
            if (!u) {
                if (uit.gelezen >= max) return { wacht: `meer dan ${max} nieuwe facturen in één ronde` };
                const stop = await hulp.magLezen();
                if (stop) return { wacht: stop };
                uit.gelezen++;
                const stap = await hulp.lees(url, b.naam);
                /* Gelezen, maar geen factuur of niet te lezen: dat is nakijkwerk voor Mathijs, geen storing. Nog eens betaald lezen geeft hetzelfde. */
                if (stap.soort === 'fout') return stap.geenBon ? { niet: stap.fout } : { fout: stap.fout };
                if (stap.soort === 'klaar') return { in: stap.kaart.bonId, nakijken: [] };
                u = stap.extract;
                if (eerste) {
                    const v = factuurVelden(u);
                    nieuw = u;
                    velden = { factuur_bedrag_cents: v.bedragCents, factuur_datum: v.datum };
                }
            }
            const v = factuurVelden(u);
            if (v.bedragCents === null) return { niet: 'Ik vind geen bedrag op deze factuur.' };
            if (v.datum === null) return { niet: 'Ik vind geen datum op deze factuur.' };
            const dubbel = await alInKistje(sb, o.orgId, hash, { datum: v.datum, cents: v.bedragCents });
            if (dubbel) return dubbel.zelfde ? { in: dubbel.id, nakijken: [] } : { niet: `Er staat al een bon van ${formatEur(v.bedragCents / 100)} van die dag in het kistje.` };
            const r = await hulp.bewaar(u, url, b.naam);
            return r.soort === 'fout' ? { fout: r.fout } : { in: r.kaart.bonId, nakijken: r.kaart.nakijken };
        };

        try {
            const bestanden = kiesFactuurBijlagen(await hulp.bestanden(m.gmail_id));
            if (!bestanden.length) los.push({ niet: 'Er zit geen pdf of foto bij deze mail.' });
            for (const [i, b] of bestanden.entries()) los.push(await eenBestand(b, i === 0));
        } catch (e) {
            console.error('[mail/kistje]', m.id, e instanceof Error ? e.message : e);
            los.push({ fout: 'Het ophalen of bewaren lukte niet.' });
        }

        const erin = los.flatMap((l) => ('in' in l ? [l] : []));
        const wacht = los.find((l) => 'wacht' in l);
        const fout = los.find((l) => 'fout' in l);
        const uitslag = fout ? 'fout' as const : erin.length ? 'in_kistje' as const : 'niet' as const;
        /* Moet er nog een bestand wachten, dan is de mail niet klaar: morgen verder. Wat er al in staat herkent hij dan aan het bestand. */
        const kistje: KistjeStand | undefined = wacht ? undefined : {
            uitslag, op: nu.toISOString(), pogingen: (oud?.kistje?.pogingen ?? 0) + 1,
            bonIds: erin.flatMap((l) => (l.in === null ? [] : [l.in])),
            reden: [...new Set(los.flatMap((l) => ('fout' in l ? [l.fout] : 'niet' in l ? [l.niet] : 'in' in l ? l.nakijken : [])))].join(' ') || null,
        };
        if (wacht && 'wacht' in wacht) { uit.wacht++; uit.gestopt ??= wacht.wacht; }
        else uit[uitslag === 'in_kistje' ? 'inKistje' : uitslag]++;
        if (!wacht && fout && 'fout' in fout) uit.fouten.push(`mail ${m.id}: ${fout.fout}`);
        if (!kistje && nieuw === oud) continue;
        const op = await sb.from('mail_berichten').update({
            ...velden, factuur_uitlezing: { ...(nieuw ?? {}), ...(kistje ? { kistje } : {}) },
            /* Alleen als er echt gelezen is: anders laat het mailscherm hem voortaan met rust zonder bedrag. */
            ...(nieuw !== oud ? { factuur_gelezen_at: nu.toISOString() } : {}), updated_at: nu.toISOString(),
        }).eq('id', m.id).eq('user_id', o.userId);
        if (op.error) throw new Error(`Uitkomst bewaren: ${op.error.message}`);
    }
    return uit;
}
