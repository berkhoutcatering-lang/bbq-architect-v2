/**
 * Van mail tot gelezen dossier (POST-01 t/m 06, LEES-02 t/m 08), één ronde.
 *
 * Leest mee en rekent na. Boekt, bestelt, verstuurt en vraagt niets: er komt geen
 * voorraad, geen bon en geen keuze op de lijst. Zie magDraaien voor de aan-knop.
 *
 * Per bestand één ketting 'levering' (kantoor_ketens, alleen de server leest die).
 * De ketting wordt vastgelegd vóór de betaalde aanroep; daardoor betaalt een
 * factuur hooguit één keer, ook als een ronde wegvalt of dubbel loopt. plan.stap:
 *   lezen → gelezen → geplaatst, of niet_gelezen (kostte niets), of fout.
 * Een fout wordt gemeld en nooit vanzelf opnieuw betaald.
 */
import { createHash } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { isDrankfactuur, type Mailgebeurtenis } from '../poortwachter';
import { laadAfzenders, startKetting } from '../poortwachterServer';
import { laadModi, type Modi } from '../schaduw';
import { natel, tekstPerPagina, type Lezing, type Natelling } from './lees';
import { bewaarPost, plaatsPost } from './opslag';
import { keurPlek, koppel, plekNaarLezing, type Identiteit } from './plek';
import { bijlagenlijst, type Bijlage } from './post';

/** Betaalde lezingen per ronde. */
export const MAX_PER_RONDE = 5;
/** Langer gaat niet naar de AI; zo blijft een lezing onder de vijf cent. */
export const MAX_TEKENS = 40_000;
const DAGEN = 7;
const UUR = 3_600_000;

export interface LeveringMail extends Mailgebeurtenis { user_id: string; gmail_id: string; ontvangen_at: string }
export interface Bestand { naam: string; mime: string; /** null: niet op te halen of te groot. */ bytes: Buffer | null }
export interface Hulp {
    haalBijlagen(m: LeveringMail): Promise<Bestand[]>;
    /** De tekstregels per pagina; null als er geen tekst in de pdf zit. */
    leesPaginas(pdf: Buffer): Promise<string[][] | null>;
    /** null = mag. Anders waarom er nu niet betaald gelezen mag worden. */
    magLezen(orgId: string): Promise<string | null>;
    leesAi(orgId: string, doc: string): Promise<{ antwoord: string; kostenCents: number; afgekapt: boolean } | { fout: string }>;
}

/** Alleen tellers en eigen woorden: dit komt in het logboek van de geplande taken. */
export interface LeveringUitslag { mails: number; gelezen: number; sluit: number; niet_gelezen: number; wacht: number; reden_wacht: string | null; mislukt: number; fouten: string[]; kosten_cents: number }

interface Plan { stap: 'lezen' | 'gelezen' | 'geplaatst' | 'niet_gelezen' | 'fout'; reden?: string; afzender?: string; lezing?: Lezing; natelling?: Natelling; /** null: de aanroep mislukte, misschien is er toch betaald. */ kosten_cents?: number | null; [k: string]: unknown }
interface Keten { id: string; bron_id: string; plan: Plan; created_at: string }

/** De testversie gebruikt de live database en mag daar niets schrijven. En hij staat uit tot Mathijs hem aanzet. */
export function magDraaien(env: Record<string, string | undefined>): boolean {
    return env.VERCEL_ENV === 'production' && env.KANTOOR_LEVERING_LEZEN === 'aan';
}

const melding = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 160);
function eis<T>(r: { data: unknown; error: { message: string } | null }, wat: string): T {
    if (r.error) throw new Error(`${wat}: ${r.error.message}`);
    return r.data as T;
}

const zoekKetens = async (sb: SupabaseClient, orgId: string, postIds: string[]): Promise<Keten[]> => postIds.length === 0 ? []
    : eis(await sb.from('kantoor_ketens').select('id, bron_id, plan, created_at').eq('organization_id', orgId).eq('soort', 'levering').eq('bron_type', 'kantoor_post').in('bron_id', postIds), 'kettingen lezen');
const zetPlan = async (sb: SupabaseClient, id: string, plan: Plan) => {
    eis(await sb.from('kantoor_ketens').update({ plan, status: plan.stap === 'fout' ? 'fout' : 'schaduw', updated_at: new Date().toISOString() }).eq('id', id), 'ketting bewaren');
};

/** Leest de tekst uit de pdf. Alles wat hier stopt, kost niets. */
async function tekstVan(b: Bestand, leesbaar: boolean, hulp: Hulp): Promise<{ doc: string } | { reden: string }> {
    if (!leesbaar) return { reden: 'het bestand is niet te openen' };
    if (b.mime.includes('xml')) return { reden: 'e-factuur: lezen we nog niet' };
    if (!b.mime.includes('pdf')) return { reden: 'foto of ander bestand: lezen we nog niet' };
    const paginas = await hulp.leesPaginas(b.bytes!);
    if (!paginas || tekstPerPagina(paginas.map((p) => p.join('\n'))).soort !== 'tekst') return { reden: 'geen tekst in de pdf: waarschijnlijk een scan' };
    const doc = paginas.map((p) => p.join('\n')).join('\f');
    if (doc.length > MAX_TEKENS) return { reden: 'te lang voor een factuur' };
    if (!/\d,\d{2}(?!\d)|\d\.\d{2}(?!\d)/.test(doc)) return { reden: 'geen enkel bedrag in de pdf' };
    return { doc };
}

/** Het antwoord van de AI, gekeurd en nagerekend door de software. */
export function verwerk(doc: string, antwoord: string, afgekapt: boolean): { lezing: Lezing; natelling: Natelling } | null {
    const k = keurPlek(doc, antwoord);
    if (!k.regels.length && !k.afgekeurd.length && Object.values(k.kop).every((v) => v === null)) return null;
    const lezing = plekNaarLezing(k, doc);
    const n = natel(lezing);
    if (!afgekapt) return { lezing, natelling: n };
    return { lezing, natelling: { sluit: false, verschilCents: n.sluit === false ? n.verschilCents : 0, waar: ['het antwoord van de AI is afgekapt', ...(n.sluit === false ? n.waar : [])] } };
}

export async function draaiLevering(sb: SupabaseClient, hulp: Hulp, opties: { nu?: Date; tijdOp?: () => boolean } = {}): Promise<LeveringUitslag> {
    const nu = opties.nu ?? new Date();
    const uit: LeveringUitslag = { mails: 0, gelezen: 0, sluit: 0, niet_gelezen: 0, wacht: 0, reden_wacht: null, mislukt: 0, fouten: [], kosten_cents: 0 };
    const mis = (waar: string, e: unknown) => { uit.mislukt++; uit.fouten.push(`${waar}: ${melding(e)}`); };

    const rijen = eis<LeveringMail[]>(await sb.from('mail_berichten')
        .select('id, organization_id, user_id, gmail_id, van_naam, van_email, onderwerp, ontvangen_at, map, heeft_bijlage, van_mij')
        .eq('map', 'facturen').eq('heeft_bijlage', true).gte('ontvangen_at', new Date(nu.getTime() - DAGEN * 24 * UUR).toISOString())
        .order('ontvangen_at', { ascending: true }).limit(500), 'mail lezen');
    const modi = await laadModi(sb);
    for (const orgId of new Set(rijen.map((m) => m.organization_id).filter((o): o is string => Boolean(o)))) {
        const afzenders = await laadAfzenders(sb, orgId);
        const mails = rijen.filter((m) => m.organization_id === orgId && isDrankfactuur(m, afzenders));
        uit.mails += mails.length;
        for (const m of mails) {
            try { await eenMail(sb, hulp, orgId, m, modi, uit, mis, nu, opties.tijdOp ?? (() => false)); }
            catch (e) { mis(`mail ${m.id}`, e); }
        }
    }
    return uit;
}

async function eenMail(sb: SupabaseClient, hulp: Hulp, orgId: string, m: LeveringMail, modi: Modi, uit: LeveringUitslag, mis: (w: string, e: unknown) => void, nu: Date, tijdOp: () => boolean) {
    const berichtId = `gmail:${m.gmail_id}`;
    const stukken = eis<{ id: string }[]>(await sb.from('kantoor_post').select('id').eq('organization_id', orgId).eq('bericht_id', berichtId), 'post lezen').map((p) => p.id);
    const ketens = await zoekKetens(sb, orgId, stukken);

    for (const k of ketens) {
        /* Al betaald gelezen, maar het plaatsen ging mis: alleen dat nog eens. */
        if (k.plan.stap === 'gelezen') await plaats(sb, orgId, k.bron_id, k.id, k.plan).catch((e) => mis(`stuk ${k.bron_id}`, e));
        /* Een vorige ronde viel weg tijdens het lezen. Misschien is er betaald: melden, niet herhalen. */
        if (k.plan.stap === 'lezen' && nu.getTime() - Date.parse(k.created_at) > UUR) {
            await zetPlan(sb, k.id, { ...k.plan, stap: 'fout', reden: 'het lezen is halverwege weggevallen' });
            mis(`stuk ${k.bron_id}`, 'het lezen is halverwege weggevallen');
        }
    }
    /* Heeft elk bewaard stuk een ketting, dan is deze mail klaar. */
    if (stukken.length > 0 && ketens.length >= stukken.length) return;

    const bestanden = await hulp.haalBijlagen(m);
    if (bestanden.some((b) => !b.bytes)) throw new Error('een bijlage is te groot of niet op te halen');
    const lijst: (Bijlage & { bestand: Bestand })[] = bestanden.map((b) => ({
        naam: b.naam, mime: b.mime, grootte: b.bytes!.length, hash: createHash('sha256').update(b.bytes!).digest('hex'),
        leesbaar: !b.mime.includes('pdf') || b.bytes!.subarray(0, 1024).includes('%PDF-'), bestand: b,
    }));
    /* Eerst alles bewaren, dan pas lezen: een stuk met een ketting betekent dat de hele mail bewaard is. */
    const echt = bijlagenlijst(lijst).bestanden as typeof lijst;
    const bewaard = await bewaarPost(sb, orgId, { berichtId, kanaal: 'mail', afzender: m.van_email ?? '', onderwerp: m.onderwerp ?? '', aankomst: m.ontvangen_at, bijlagen: lijst }, () => berichtId);

    const gehad = new Set(ketens.map((k) => k.bron_id));
    for (const [i, stuk] of bewaard.entries()) {
        if (gehad.has(stuk.id)) continue;
        gehad.add(stuk.id);
        try { await eenStuk(sb, hulp, orgId, m, stuk, echt[i], modi, uit, tijdOp); }
        catch (e) { mis(`stuk ${stuk.id}`, e); }
    }
}

async function eenStuk(sb: SupabaseClient, hulp: Hulp, orgId: string, m: LeveringMail, stuk: { id: string; naam: string; leesbaar: boolean }, b: Bijlage & { bestand: Bestand }, modi: Modi, uit: LeveringUitslag, tijdOp: () => boolean) {
    const basis = { afzender: m.van_naam || m.van_email || 'onbekend', kosten_cents: 0 };
    const start = (plan: Plan) => startKetting(sb, { organization_id: orgId, soort: 'levering', bron_type: 'kantoor_post', bron_id: stuk.id, titel: `${basis.afzender} · ${stuk.naam}`, status: 'schaduw', plan }, modi);

    const t = await tekstVan(b.bestand, stuk.leesbaar, hulp);
    if ('reden' in t) {
        if ((await start({ ...basis, stap: 'niet_gelezen', reden: t.reden })).gestart) uit.niet_gelezen++;
        return;
    }

    /* Precies hetzelfde bestand al gelezen (nog eens gemaild)? Dan die lezing, zonder te betalen. */
    const zelfde = eis<{ id: string }[]>(await sb.from('kantoor_post').select('id').eq('organization_id', orgId).eq('hash', b.hash), 'post lezen').map((p) => p.id).filter((id) => id !== stuk.id);
    const eerder = (await zoekKetens(sb, orgId, zelfde)).find((k) => k.plan.lezing);
    if (!eerder) {
        const reden = uit.gelezen >= MAX_PER_RONDE ? 'genoeg voor deze ronde' : tijdOp() ? 'de tijd is op' : await hulp.magLezen(orgId);
        if (reden) { uit.wacht++; uit.reden_wacht = reden; return; }
    }

    const { gestart, id } = await start({ ...basis, stap: 'lezen' });
    if (!gestart || !id) return;
    let plan: Plan;
    if (eerder) plan = { ...basis, stap: 'gelezen', lezing: eerder.plan.lezing, natelling: eerder.plan.natelling, overgenomen_van: eerder.id };
    else {
        const a = await hulp.leesAi(orgId, t.doc).catch((e) => ({ fout: melding(e) }));
        const kosten = 'fout' in a ? null : a.kostenCents;
        uit.kosten_cents += kosten ?? 0;
        const r = 'fout' in a ? null : verwerk(t.doc, a.antwoord, a.afgekapt);
        if (!r) {
            const reden = 'fout' in a ? a.fout : 'het antwoord van de AI is niet te gebruiken';
            await zetPlan(sb, id, { ...basis, stap: 'fout', reden, kosten_cents: kosten });
            throw new Error(reden);
        }
        plan = { ...basis, stap: 'gelezen', ...r, kosten_cents: kosten };
    }
    await zetPlan(sb, id, plan);
    uit.gelezen++;
    if (plan.natelling?.sluit) uit.sluit++;
    await plaats(sb, orgId, stuk.id, id, plan);
}

/** Zet het gelezen stuk in zijn dossier. Alleen een leverancier met een kloppend nummer telt; anders wacht het dossier op Mathijs. */
async function plaats(sb: SupabaseClient, orgId: string, postId: string, ketenId: string, plan: Plan) {
    const kop = plan.lezing!.kop;
    const lev = eis<{ id: number; naam: string; kvk: string | null; btw_nummer: string | null; iban: string | null }[]>(
        await sb.from('leveranciers').select('id, naam, kvk, btw_nummer, iban').eq('organization_id', orgId).is('archived_at', null), 'leveranciers lezen');
    const eigen = eis<{ kvk?: string; btw?: string; btw_nummer?: string; iban?: string } | null>(
        await sb.from('settings').select('kvk, btw, btw_nummer, iban').eq('organization_id', orgId).limit(1).maybeSingle(), 'instellingen lezen');
    const k = koppel({ kvk: kop.kvk, btwNummer: kop.btwNummer, iban: kop.iban }, lev.map((l): Identiteit => ({ id: String(l.id), naam: l.naam, kvk: l.kvk, btw: l.btw_nummer, iban: l.iban })),
        [{ kvk: eigen?.kvk, btw: eigen?.btw, iban: eigen?.iban }, { btw: eigen?.btw_nummer }]);
    const d = await plaatsPost(sb, orgId, postId, { leverancierId: k.soort === 'gekoppeld' ? Number(k.id) : null, factuurnummer: kop.factuurnummer, gelezen: plan.afzender ?? null }, plan.lezing!.credit ? 'creditnota' : 'inkoopfactuur');
    await zetPlan(sb, ketenId, { ...plan, stap: 'geplaatst', koppeling: k, dossier_id: d.dossierId, dossier_status: d.status, vraag: d.vraag });
}
