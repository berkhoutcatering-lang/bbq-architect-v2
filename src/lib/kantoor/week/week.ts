/**
 * De week klaarzetten: wat er op maandag geregeld wordt zodat dinsdag gewoon
 * kan beginnen. Puur; de rijen en de dag komen van buiten.
 *
 * Vier stappen: de keukenklussen verdelen, bestellen, aanvullen wat bijna op
 * is en navragen wat over allergieën niet bekend is. Het kantoor stelt voor,
 * Mathijs beslist. Allergieën vult het kantoor nooit in; het vraagt alleen.
 */
import { eindeVanWeek, soortDag } from '@/lib/kantoor/dagsoort';
import { TEKST_LETOP } from '@/lib/today/bestelling-taken';
import { amsterdamDag, plusDagen } from '@/lib/today/vandaagBlokken';
import type { Wensen } from '@/lib/winkel/store';

export interface WeekRegel { id: number; naam: string; aantal: number; klaar_op: string; klaargezet_at: string | null; opgehaald_at: string | null; alcohol: boolean | null; event_id: number | null }
export interface WeekOrder {
    id: number; nummer: string; contact_naam: string | null; contact_email: string | null; contact_telefoon: string | null;
    opmerking: string | null; wensen: Wensen | null;
    winkel_order_regels: WeekRegel[];
}
export const WEEKORDER_KOLOMMEN = 'id, nummer, contact_naam, contact_email, contact_telefoon, opmerking, wensen, '
    + 'winkel_order_regels!inner(id, naam, aantal, klaar_op, klaargezet_at, opgehaald_at, alcohol, event_id)';
/** Zo ver vooruit kijkt de week: allergieën vraag je op tijd na. */
export const WEKEN_VOORUIT_DAGEN = 14;

const DATUM = new Intl.DateTimeFormat('nl-NL', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' });
export const langeDag = (dag: string) => { const t = DATUM.format(new Date(`${dag}T12:00:00Z`)); return t.charAt(0).toUpperCase() + t.slice(1); };
const naamVan = (o: Pick<WeekOrder, 'contact_naam' | 'nummer'>) => o.contact_naam?.trim() || o.nummer;
const watVan = (regels: readonly WeekRegel[]) => regels.map((r) => (r.aantal === 1 ? r.naam : `${r.aantal}× ${r.naam}`)).join(', ');

/** Wat er per ophaaldag nog gemaakt moet worden. Drank en wat al klaarstaat hoeft niet. */
function teMaken(o: WeekOrder): Map<string, WeekRegel[]> {
    const dagen = new Map<string, WeekRegel[]>();
    for (const r of o.winkel_order_regels) {
        if (r.alcohol || r.klaargezet_at || r.opgehaald_at) continue;
        const dag = r.klaar_op.slice(0, 10);
        dagen.set(dag, [...(dagen.get(dag) ?? []), r]);
    }
    return dagen;
}

/* ── Keukenklussen ─────────────────────────────────────────────────────── */

/**
 * Een klus is een taak op de keukenlijst (prep_tasks); de sleutel zegt bij welke
 * bestelling en ophaaldag hij hoort. Ook "allergieën gevraagd" en "deze
 * bestelronde is gedaan" staan daar, als taak die meteen af is.
 */
export interface KlusRij { id: number; text: string | null; dagen: number | null; status: string | null; batch_key: string | null; completed_at?: string | null }
export const KLUS_KOLOMMEN = 'id, text, dagen, status, batch_key, completed_at';
/** Filter voor PostgREST: alleen de taken van het kantoor. */
export const KANTOORTAKEN = 'batch_key.like."bestelling:*",batch_key.like."allergie:*",batch_key.like."bestelronde:*"';
export const allergieSleutel = (orderId: number) => `allergie:${orderId}`;
export const rondeSleutel = (leverancierId: number, dag: string) => `bestelronde:${leverancierId}:${dag}`;
export interface KlusVoorstel { sleutel: string; orderId: number; titel: string; wat: string; ophaaldag: string; /** Voorgestelde dag om het te maken. */ dag: string; dagen: string[] }
export interface Keukenklus { id: number; orderId: number; ophaaldag: string; dag: string; tekst: string; klaar: boolean }

export const klusSleutel = (orderId: number, ophaaldag: string) => `bestelling:${orderId}:${ophaaldag}`;
/** Een taak die het kantoor zelf bijhoudt (klus, allergievraag, bestelronde). Geen voorbereiding van een feest. */
export const isKantoorTaak = (sleutel: string | null | undefined) => /^(bestelling|allergie|bestelronde):/.test(sleutel ?? '');
/** Alleen de aantekeningen ("allergieën gevraagd", "bestelronde klaar"): die zijn geen keukenwerk. */
export const isKantoorNotitie = (sleutel: string | null | undefined) => /^(allergie|bestelronde):/.test(sleutel ?? '');
export const dagenTussen = (van: string, tot: string) => Math.round((Date.parse(`${tot}T12:00:00Z`) - Date.parse(`${van}T12:00:00Z`)) / 86_400_000);

/** De laatste winkeldag voor het ophalen; is die er niet meer, dan de ophaaldag zelf. */
function maakdag(ophaaldag: string, vandaag: string): string {
    for (let d = plusDagen(ophaaldag, -1); d >= vandaag; d = plusDagen(d, -1)) if (soortDag(d) === 'werk') return d;
    return ophaaldag;
}

export function klusVoorstellen(orders: readonly WeekOrder[], bestaand: readonly KlusRij[], vandaag: string): KlusVoorstel[] {
    const al = new Set(bestaand.map((k) => k.batch_key));
    const tot = eindeVanWeek(vandaag);
    return orders.flatMap((o) => [...teMaken(o)].flatMap(([ophaaldag, regels]) => {
        const sleutel = klusSleutel(o.id, ophaaldag);
        if (ophaaldag < vandaag || al.has(sleutel)) return [];
        const dag = maakdag(ophaaldag, vandaag);
        if (dag > tot) return [];
        const dagen: string[] = [];
        for (let d = vandaag; d <= ophaaldag; d = plusDagen(d, 1)) dagen.push(d);
        return [{ sleutel, orderId: o.id, titel: naamVan(o), wat: watVan(regels), ophaaldag, dag, dagen }];
    })).sort((a, b) => a.dag.localeCompare(b.dag) || a.ophaaldag.localeCompare(b.ophaaldag) || a.titel.localeCompare(b.titel, 'nl'));
}

/** De klussen die verdeeld zijn. "Niet nodig" (skipped) staat er niet meer bij. */
export function keukenklussen(rijen: readonly KlusRij[]): Keukenklus[] {
    return rijen.flatMap((r) => {
        const m = /^bestelling:(\d+):(\d{4}-\d{2}-\d{2})$/.exec(r.batch_key ?? '');
        if (!m || r.status === 'skipped') return [];
        return [{ id: r.id, orderId: Number(m[1]), ophaaldag: m[2], dag: plusDagen(m[2], -Math.max(0, r.dagen ?? 0)), tekst: r.text ?? 'Klus', klaar: r.status === 'done' }];
    }).sort((a, b) => a.dag.localeCompare(b.dag) || a.tekst.localeCompare(b.tekst, 'nl'));
}

/** Wat er nog opgehaald wordt, als klussleutel. Opgehaald, verzet of geannuleerd staat er niet meer bij. */
export const komendeSleutels = (orders: readonly WeekOrder[]): Set<string> =>
    new Set(orders.flatMap((o) => o.winkel_order_regels.filter((r) => !r.opgehaald_at).map((r) => klusSleutel(o.id, r.klaar_op.slice(0, 10)))));

/** De verdeelde klussen van bestellingen die nog komen. Is de bestelling weg, dan is de klus dat ook. */
export function lopendeKlussen(orders: readonly WeekOrder[], taken: readonly KlusRij[]): Keukenklus[] {
    const komt = komendeSleutels(orders);
    return keukenklussen(taken).filter((k) => komt.has(klusSleutel(k.orderId, k.ophaaldag)));
}

/* ── Allergieën ────────────────────────────────────────────────────────── */

export interface AllergieVraag { orderId: number; nummer: string; naam: string; dag: string; wat: string; email: string | null; telefoon: string | null; hoe: 'mail' | 'bel' | 'niets'; /** De dag waarop het gevraagd is. */ gevraagd: string | null }

/** Vanaf zoveel stuks van één ding is het eten voor een groep; bij een los product vragen we niets. */
const GROEP = 4;

const ietsBekend = (o: WeekOrder) => Boolean(o.wensen && (o.wensen.allergenen.length || o.wensen.glutenvrij > 0 || o.wensen.overig.length)) || TEKST_LETOP.test(o.opmerking ?? '');

export function allergieVragen(orders: readonly WeekOrder[], taken: readonly KlusRij[], vandaag: string): AllergieVraag[] {
    const gevraagd = new Map(taken.map((t) => [t.batch_key, t.completed_at ? amsterdamDag(new Date(t.completed_at)) : vandaag]));
    const tot = plusDagen(vandaag, WEKEN_VOORUIT_DAGEN);
    return orders.flatMap((o): AllergieVraag[] => {
        if (ietsBekend(o)) return [];
        const eerste = [...teMaken(o)].filter(([dag, regels]) => dag >= vandaag && dag <= tot && regels.some((r) => r.aantal >= GROEP)).sort(([a], [b]) => a.localeCompare(b))[0];
        if (!eerste) return [];
        const email = o.contact_email?.trim() || null, telefoon = o.contact_telefoon?.trim() || null;
        return [{
            orderId: o.id, nummer: o.nummer, naam: naamVan(o), dag: eerste[0], wat: watVan(eerste[1]), email, telefoon,
            hoe: email ? 'mail' : telefoon ? 'bel' : 'niets',
            gevraagd: gevraagd.get(allergieSleutel(o.id)) ?? null,
        }];
    }).sort((a, b) => Number(Boolean(a.gevraagd)) - Number(Boolean(b.gevraagd)) || a.dag.localeCompare(b.dag) || a.naam.localeCompare(b.naam, 'nl'));
}

export function allergieMail(v: Pick<AllergieVraag, 'dag' | 'wat'>, afzender: string): { onderwerp: string; tekst: string } {
    const dag = langeDag(v.dag);
    return {
        onderwerp: `Je bestelling voor ${dag.charAt(0).toLowerCase()}${dag.slice(1)}: allergieën?`,
        tekst: `Hoi,\n\n${dag} staat dit voor je klaar: ${v.wat}.\n\nIs er iemand met een allergie, of iets wat iemand niet eet? Laat het even weten, dan kijken we wat we kunnen doen.\n\nGroet,\n${afzender}`,
    };
}

/* ── Bijna op ──────────────────────────────────────────────────────────── */

export interface VoorraadRij { id: string; naam: string; eenheid: 'stuk' | 'gram'; voorraad: number; bestel_handmatig: number | null }
export interface AfboekingRij { winkel_product_id: string; hoeveelheid: number }
export interface BijnaOp { productId: string; naam: string; eenheid: 'stuk' | 'gram'; voorraad: number; perWeek: number; /** Genoeg voor zoveel dagen. */ dagen: number; /** Genoeg voor twee weken, naast wat er ligt. */ voorstel: number }

export const VERKOOP_DAGEN = 28;

/**
 * Wat er binnen een week op is, als het zo doorgaat. `sinds` = de eerste
 * boeking in het logboek: korter dan een week cijfers zegt nog niets.
 */
export function bijnaOp(producten: readonly VoorraadRij[], afboekingen: readonly AfboekingRij[], sinds: string | null, nu: Date): BijnaOp[] {
    const dagen = sinds ? Math.min(VERKOOP_DAGEN, dagenTussen(sinds.slice(0, 10), amsterdamDag(nu))) : 0;
    if (dagen < 7) return [];
    const weg = new Map<string, number>();
    for (const a of afboekingen) if (a.hoeveelheid < 0) weg.set(a.winkel_product_id, (weg.get(a.winkel_product_id) ?? 0) - a.hoeveelheid);
    return producten.flatMap((p) => {
        const perWeek = Math.round(((weg.get(p.id) ?? 0) / dagen) * 70) / 10;
        if (perWeek <= 0 || p.voorraad >= perWeek || p.bestel_handmatig !== null) return [];
        const over = Math.max(0, p.voorraad);
        return [{ productId: p.id, naam: p.naam, eenheid: p.eenheid, voorraad: p.voorraad, perWeek, dagen: Math.floor((over / perWeek) * 7), voorstel: Math.ceil(perWeek * 2 - over) }];
    }).sort((a, b) => a.dagen - b.dagen || a.naam.localeCompare(b.naam, 'nl'));
}

/* ── De stappen ────────────────────────────────────────────────────────── */

export type StapId = 'klussen' | 'bestellen' | 'aanvullen' | 'allergie';
export interface Stap { id: StapId; titel: string; zin: string; open: number; /** De bron was niet te lezen: we weten niet of hier iets te doen is. */ onbekend?: true }
export interface StapTelling {
    voorstellen: number; verdeeld: number; teBestellen: number; bijnaOp: number; allergie: number;
    /** Ingrediënten zonder koppeling: wat daarvoor nodig is, staat niet in het bestelvoorstel. */
    ongekoppeld?: number;
}

const tel = (n: number, een: string, meer: string) => `${n} ${n === 1 ? een : meer}`;

/** `nietGelezen`: de stappen waarvan de bron niet te lezen was. Die krijgen geen vinkje. */
export function weekstappen(t: StapTelling, nietGelezen: ReadonlySet<StapId> = new Set()): Stap[] {
    const los = t.ongekoppeld ?? 0, koppel = tel(los, 'ingrediënt', 'ingrediënten');
    const stappen: Stap[] = [
        { id: 'klussen', titel: 'Keukenklussen verdelen', open: t.voorstellen, zin: t.voorstellen ? `${tel(t.voorstellen, 'bestelling', 'bestellingen')} nog verdelen` : t.verdeeld ? `${tel(t.verdeeld, 'klus', 'klussen')} verdeeld` : 'Niets te maken deze week' },
        {
            id: 'bestellen', titel: 'Bestellen', open: t.teBestellen || (los ? 1 : 0),
            zin: t.teBestellen ? `${tel(t.teBestellen, 'voorstel', 'voorstellen')} nakijken${los ? `, ${koppel} niet gekoppeld` : ''}` : los ? `${koppel} niet gekoppeld: het voorstel is niet compleet` : 'Niets te bestellen',
        },
        { id: 'aanvullen', titel: 'Aanvullen wat bijna op is', open: t.bijnaOp, zin: t.bijnaOp ? `${tel(t.bijnaOp, 'product raakt', 'producten raken')} op` : 'Er raakt niets op' },
        { id: 'allergie', titel: 'Navragen over allergieën', open: t.allergie, zin: t.allergie ? `Bij ${tel(t.allergie, 'bestelling', 'bestellingen')} niets bekend` : 'Alles bekend of gevraagd' },
    ];
    return stappen.map((x) => (nietGelezen.has(x.id) ? { ...x, open: 0, onbekend: true as const, zin: 'Kon niet gelezen worden' } : x));
}
