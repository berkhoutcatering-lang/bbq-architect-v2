/**
 * Opslag van het kantoor: post, taken en besluiten bewaren in de database.
 *
 * De regels (volgorde, wie wat mag, precies één keer) staan in de functies van
 * migratie 20261231090000_kantoor_opslag (en 20270103100000_kantoor_terugdraaien
 * voor de datum bij het plaatsen en de ene tik). Hier staat alleen de vertaling van en
 * naar de zuivere laag (post.ts, register.ts, besluit.ts). Schrijf nooit om die
 * functies heen: de database weigert het.
 *
 * sb is overal de server-verbinding, behalve bij kiesBesluit, keurGoed en
 * allesZoalsGetoond: die werken alleen met de eigen login van Mathijs.
 *
 * Fouten gooien altijd, met de code van de database (WV040 t/m WV048).
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Besluit, Besluitstatus, Lijstvoorstel, Urgentie } from './besluit';
import { bijlagenlijst, bronSoort, RECEPT_INKOOPFACTUUR, type Bericht, type Bijlage, type Docsoort } from './post';
import type { Status, Wie } from './register';

type Json = Record<string, unknown>;

export class OpslagFout extends Error {
    constructor(message: string, public code: string | null) { super(message); }
}

async function roep<T>(sb: SupabaseClient, functie: string, invoer: Json): Promise<T> {
    const { data, error } = await sb.rpc(functie, invoer);
    if (error) throw new OpslagFout(`${functie}: ${error.message}`, error.code ?? null);
    return data as T;
}

const MAX_RIJEN = 1000;
/** Supabase geeft hooguit 1000 rijen en zegt dat niet. Liever een fout dan een halve lijst. */
function rijen<T>(r: { data: unknown; error: { message: string } | null }, wat: string): T[] {
    if (r.error) throw new OpslagFout(`${wat} lezen: ${r.error.message}`, null);
    const uit = (r.data ?? []) as T[];
    if (uit.length >= MAX_RIJEN) throw new OpslagFout(`${wat}: meer dan ${MAX_RIJEN} regels, de lijst is niet compleet`, null);
    return uit;
}

/* ---------- Post (POST-01, 02, 05, 06) ---------- */

export interface BewaardStuk { id: string; nieuw: boolean; naam: string; leesbaar: boolean }

/** Bewaart elke echte bijlage één keer. Wat niet opent, wordt ook bewaard: dat is een vraag voor Mathijs. */
export async function bewaarPost(sb: SupabaseClient, orgId: string, m: Bericht, vindplaats: (b: Bijlage) => string | null): Promise<BewaardStuk[]> {
    const uit: BewaardStuk[] = [];
    for (const b of bijlagenlijst(m.bijlagen).bestanden) {
        const r = await roep<{ id: string; nieuw: boolean; leesbaar: boolean }>(sb, 'kantoor_post_ontvang', {
            p_org: orgId, p_bericht_id: m.berichtId, p_kanaal: m.kanaal, p_afzender: m.afzender, p_aankomst: m.aankomst,
            p_naam: b.naam, p_soort: bronSoort(b), p_hash: b.hash, p_leesbaar: b.leesbaar !== false, p_vindplaats: vindplaats(b),
        });
        uit.push({ ...r, naam: b.naam });
    }
    return uit;
}

const recept = () => RECEPT_INKOOPFACTUUR.map((r) => ({ taak_id: r.taakId, team: r.team, voorgangers: r.voorgangers }));

export interface Geplaatst { dossierId: string; nieuw: boolean; status: string; taken: number; vraag: string | null }

/**
 * leverancierId is een BEVESTIGDE leverancier, nooit de naam die AI las (die mag in gelezen).
 * datum: de factuurdatum. Een nummer dat een jaar later terugkomt, wordt daarmee een vraag.
 */
export async function plaatsPost(
    sb: SupabaseClient, orgId: string, postId: string,
    kop: { leverancierId: number | null; factuurnummer: string | null; gelezen?: string | null; datum?: string | null }, soort: Exclude<Docsoort, 'prijslijst'> = 'inkoopfactuur',
): Promise<Geplaatst> {
    const plaats = () => roep<{ dossier_id: string; nieuw: boolean; status: string; taken: number; vraag?: string | null }>(sb, 'kantoor_post_plaats_op', {
        p_org: orgId, p_post: postId, p_leverancier_id: kop.leverancierId, p_factuurnummer: kop.factuurnummer,
        p_leverancier_gelezen: kop.gelezen ?? null, p_dossiersoort: soort, p_taken: soort === 'inkoopfactuur' ? recept() : [], p_datum: kop.datum ?? null,
    });
    /* Plaatste een ander hetzelfde stuk net tegelijk, dan geeft nog één keer proberen diens dossier. */
    const r = await plaats().catch((e) => { if (e instanceof OpslagFout && e.code === '23505') return plaats(); throw e; });
    return { dossierId: r.dossier_id, nieuw: r.nieuw, status: r.status, taken: r.taken, vraag: r.vraag ?? null };
}

/** Aanroepen zodra een dossier later open gaat: na leverancier bevestigen, losmaken of koppelen. Opnieuw aanroepen maakt niets dubbel. */
export function maakTaken(sb: SupabaseClient, orgId: string, dossierId: string): Promise<number> {
    return roep(sb, 'kantoor_taken_maak', { p_org: orgId, p_dossier: dossierId, p_taken: recept() });
}

/* ---------- Taken (SYNC-02, 03) ---------- */

/** van is de status die je zag. Is die intussen anders, dan gebeurt er niets en volgt WV044. */
export function zetTaak(sb: SupabaseClient, orgId: string, opdrachtId: string, van: Status, naar: Status, wie: Exclude<Wie, 'mathijs' | 'regel'>,
    extra: { uitkomst?: Json; bewijs?: Json; fout?: string; door?: string } = {}): Promise<Status> {
    return roep(sb, 'kantoor_taak_zet', {
        p_org: orgId, p_opdracht: opdrachtId, p_van: van, p_naar: naar, p_wie: wie,
        p_uitkomst: extra.uitkomst ?? null, p_bewijs: extra.bewijs ?? null, p_fout: extra.fout ?? null, p_door: extra.door ?? null,
    });
}

export interface Taakrij { id: string; dossier_id: string; taak_id: string; object: string; versie: number; kamer: string }

/** Taken die nu kunnen starten, oudste eerst, hooguit 200 per keer. taakIds: wat de aanroeper zelf kan doen. */
export function leesUitvoerbaar(sb: SupabaseClient, orgId: string, taakIds: string[]): Promise<Taakrij[]> {
    return roep(sb, 'kantoor_taken_startbaar', { p_org: orgId, p_taken: taakIds });
}

/* ---------- Besluiten (BESLUIT-01 t/m 07, 51) ---------- */

/** Een besluit heeft geen eigen status in de database: die staat bij de taak. */
const BESLUITSTATUS: Partial<Record<Status, Besluitstatus>> = {
    akkoord_nodig: 'open', goedgekeurd: 'akkoord', afgewezen: 'afgewezen', teruggestuurd: 'teruggestuurd',
    uitgevoerd: 'uitgevoerd', uitvoering_onzeker: 'onzeker', bevestigd: 'dicht',
};

/** gegevens: wat er na akkoord uitgevoerd wordt, zoals het bewaard is. */
export type OpgeslagenBesluit = Besluit & { opdrachtId: string; gegevens: Json };

interface Keuzerij {
    id: string; versie: number; actie: string; bestemming: string; vraag: string; waarschuwing: string | null; urgentie: Urgentie; uiterlijk: string | null;
    reden: string | null; gekozen: string | null; voorstel: Json; taak: { id: string; dossier_id: string; kamer: string; taak_id: string; taakstatus: Status; bewijs: unknown };
}

/** Alles wat nog loopt op de ene lijst, klaar voor bundel, sorteer en dagstart uit besluit.ts. */
export async function leesBesluiten(sb: SupabaseClient, orgId: string): Promise<OpgeslagenBesluit[]> {
    const lijst = rijen<Keuzerij>(await sb.from('kantoor_keuzes')
        .select('id, versie, actie, bestemming, vraag, waarschuwing, urgentie, uiterlijk, reden, gekozen, voorstel, taak:kantoor_opdrachten!opdracht_id!inner(id, dossier_id, kamer, taak_id, taakstatus, bewijs)')
        .eq('organization_id', orgId).not('opdracht_id', 'is', null)
        .in('taak.taakstatus', ['akkoord_nodig', 'goedgekeurd', 'uitvoering_onzeker', 'uitgevoerd', 'teruggestuurd'])
        .order('created_at').limit(MAX_RIJEN), 'besluiten');
    const nieuwste = new Map<string, number>();
    for (const k of lijst) nieuwste.set(k.taak.id, Math.max(nieuwste.get(k.taak.id) ?? 0, k.versie));
    return lijst.map((k) => ({
        id: k.id, opdrachtId: k.taak.id, gegevens: k.voorstel, dossierId: k.taak.dossier_id, actie: k.actie, bestemming: k.bestemming, versie: k.versie,
        gemaaktDoor: { team: k.taak.kamer, taakId: k.taak.taak_id }, voorstel: k.vraag, waarschuwing: k.waarschuwing,
        /* Is er een nieuwer voorstel, of kent dit besluit geen eigen stand, dan telt dit niet meer. */
        status: k.versie < nieuwste.get(k.taak.id)! ? 'verouderd' : BESLUITSTATUS[k.taak.taakstatus] ?? 'verouderd',
        soort: k.urgentie, akkoordVersie: k.gekozen === 'A' ? k.versie : null, reden: k.reden, bewijs: k.taak.bewijs, uiterlijk: k.uiterlijk,
    }));
}

/** voorstel is precies wat er na akkoord wordt uitgevoerd; vraag is wat Mathijs leest. */
export interface Voorstel { vraag: string; voorstel: Json; waarschuwing: string | null }

export function vraagBesluit(sb: SupabaseClient, orgId: string, opdrachtId: string, v: Voorstel & { actie: string; bestemming: string; urgentie: Urgentie; uiterlijk?: string }): Promise<string> {
    return roep(sb, 'kantoor_besluit_vraag', {
        p_org: orgId, p_opdracht: opdrachtId, p_actie: v.actie, p_bestemming: v.bestemming, p_vraag: v.vraag, p_voorstel: v.voorstel,
        p_waarschuwing: v.waarschuwing, p_urgentie: v.urgentie, p_uiterlijk: v.uiterlijk ?? null,
    });
}

/** Een ander voorstel: het oude (ook een akkoord erop) vervalt. Loopt de uitvoering of is die gebeurd: WV047. */
export async function wijzigBesluit(sb: SupabaseClient, orgId: string, opdrachtId: string, v: Voorstel): Promise<{ opdrachtId: string; besluitId: string }> {
    const r = await roep<{ opdracht_id: string; besluit_id: string }>(sb, 'kantoor_besluit_wijzig', {
        p_org: orgId, p_opdracht: opdrachtId, p_vraag: v.vraag, p_voorstel: v.voorstel, p_waarschuwing: v.waarschuwing,
    });
    return { opdrachtId: r.opdracht_id, besluitId: r.besluit_id };
}

export type Tikuitslag = { ok: true } | { ok: false; reden: 'veranderd' | 'al_beslist' | 'reden_nodig' };

/** Alleen met de login van Mathijs. De tik geldt voor precies de versie die hij zag. */
export function kiesBesluit(sb: SupabaseClient, orgId: string, besluitId: string, versie: number, keuze: 'goedkeuren' | 'terugsturen' | 'afwijzen', reden?: string): Promise<Tikuitslag> {
    return roep(sb, 'kantoor_besluit_kies', { p_org: orgId, p_besluit: besluitId, p_versie: versie, p_keuze: keuze, p_reden: reden ?? null });
}

/** invoerId: het akkoord staat nu op die levering. Afwezig: het bleef bij het antwoord (schaduw, of een ander soort besluit). */
export type Goeduitslag = { ok: true; invoerId?: string } | { ok: false; reden: 'veranderd' | 'al_beslist' };

/**
 * "Goed" van Mathijs, met zijn eigen login. Gaat het over een verschil bij een echte levering, dan zet de
 * database het akkoord in dezelfde handeling op die levering. Kan dat niet, dan is er ook niet goedgekeurd.
 */
export async function keurGoed(sb: SupabaseClient, orgId: string, besluitId: string, versie: number): Promise<Goeduitslag> {
    const r = await roep<{ ok: boolean; reden?: 'veranderd' | 'al_beslist'; invoer_id?: string }>(sb, 'kantoor_besluit_tik', { p_org: orgId, p_besluit: besluitId, p_versie: versie });
    if (!r.ok) return { ok: false, reden: r.reden ?? 'veranderd' };
    return r.invoer_id ? { ok: true, invoerId: r.invoer_id } : { ok: true };
}

/** code: die van de database, als het akkoord niet op de levering kon (reden 'fout'). */
export interface Tegengehouden { besluitId: string; reden: 'veranderd' | 'al_beslist' | 'fout'; code?: string }

/**
 * Eén tik voor de getoonde lijst (stelLijstSamen: zonder waarschuwing). Elk besluit krijgt
 * een eigen akkoord. Een voorstel verandert nooit van inhoud onder hetzelfde nummer, dus
 * wat zonder waarschuwing getoond werd, heeft er nog steeds geen. Kan er één niet, dan gaan de andere door.
 */
export async function allesZoalsGetoond(sb: SupabaseClient, orgId: string, getoond: Lijstvoorstel[]): Promise<{ akkoord: string[]; leveringen: string[]; tegengehouden: Tegengehouden[] }> {
    const akkoord: string[] = [];
    const leveringen = new Set<string>();
    const tegengehouden: Tegengehouden[] = [];
    for (const [besluitId, versie] of new Map(getoond.map((g) => [g.besluitId, g.versie]))) {
        try {
            const r = await keurGoed(sb, orgId, besluitId, versie);
            if (r.ok === false) { tegengehouden.push({ besluitId, reden: r.reden }); continue; }
            akkoord.push(besluitId);
            if (r.invoerId) leveringen.add(r.invoerId);
        } catch (e) {
            /* Geen rechten geldt voor alles; de rest gaat over dit ene besluit. */
            if (!(e instanceof OpslagFout) || !e.code || e.code === '42501') throw e;
            tegengehouden.push({ besluitId, reden: 'fout', code: e.code });
        }
    }
    return { akkoord, leveringen: [...leveringen], tegengehouden };
}

/* ---------- Uitvoeren (precies één keer, SYNC-06) ---------- */

/** sleutel blijft gelijk als het later nog eens gestart wordt. Geef hem mee aan de bestemming. */
export interface Uitvoeropdracht { sleutel: string; versie: number; actie: string; bestemming: string; voorstel: Json }

/**
 * Voert een goedgekeurd besluit uit. De database zet de taak eerst op onzeker; pas met
 * bewijs wordt hij uitgevoerd. Gaat er iets mis, dan blijft hij onzeker en volgt
 * herstelBesluit. Er wordt nooit vanzelf herhaald.
 */
export async function voerBesluit(sb: SupabaseClient, orgId: string, opdrachtId: string, doe: (o: Uitvoeropdracht) => Promise<Json>): Promise<'uitgevoerd' | 'uitvoering_onzeker'> {
    const s = await roep<{ besluit_id: string; versie: number; actie: string; bestemming: string; voorstel: Json; uitvoering: string }>(
        sb, 'kantoor_besluit_start', { p_org: orgId, p_opdracht: opdrachtId });
    try {
        const bewijs = await doe({ sleutel: s.besluit_id, versie: s.versie, actie: s.actie, bestemming: s.bestemming, voorstel: s.voorstel });
        await roep(sb, 'kantoor_besluit_klaar', { p_org: orgId, p_opdracht: opdrachtId, p_uitvoering: s.uitvoering, p_bewijs: bewijs });
        return 'uitgevoerd';
    } catch (e) {
        console.error('[kantoor] uitvoering onzeker', opdrachtId, e instanceof Error ? e.message : String(e));
        return 'uitvoering_onzeker';
    }
}

/**
 * Leest de bestemming terug en legt alleen dat vast. Niet gebeurd: het besluit staat weer
 * op goedgekeurd en kan nog wijzigen; opnieuw uitvoeren is een aparte stap.
 */
export async function herstelBesluit(sb: SupabaseClient, orgId: string, opdrachtId: string, leesTerug: () => Promise<{ gebeurd: boolean; bewijs: Json }>): Promise<'uitgevoerd' | 'goedgekeurd'> {
    const r = await leesTerug();
    return roep(sb, 'kantoor_besluit_teruggelezen', { p_org: orgId, p_opdracht: opdrachtId, p_gebeurd: r.gebeurd, p_bewijs: r.bewijs });
}
