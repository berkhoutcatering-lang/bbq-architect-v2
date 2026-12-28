/**
 * De week klaarzetten: wat er op maandag geregeld wordt zodat dinsdag gewoon
 * kan beginnen. Puur; de rijen en de dag komen van buiten.
 *
 * Vijf stappen: de keukenklussen verdelen, opdrachten voorbereiden, bestellen,
 * aanvullen wat bijna op is en navragen wat over allergieën niet bekend is. Het
 * kantoor stelt voor, Mathijs beslist. Allergieën vult het kantoor nooit in; het
 * vraagt alleen. Een tijd die nergens staat, blijft leeg.
 */
import { eindeVanWeek, soortDag } from '@/lib/kantoor/dagsoort';
import type { ArtikelStappen, GerechtStap } from '@/lib/keukenplanner/gerechtStappen';
import { TEKST_LETOP } from '@/lib/today/bestelling-taken';
import { PRIJS_VOLGT_NAAM } from '@/lib/winkel/handmatig';
import { amsterdamDag, plusDagen } from '@/lib/today/vandaagBlokken';
import type { Wensen } from '@/lib/winkel/store';

export interface WeekRegel { id: number; naam: string; aantal: number; klaar_op: string; klaargezet_at: string | null; opgehaald_at: string | null; alcohol: boolean | null; event_id: number | null; artikel_id?: string | null }
export interface WeekOrder {
    id: number; nummer: string; contact_naam: string | null; contact_email: string | null; contact_telefoon: string | null;
    opmerking: string | null; wensen: Wensen | null;
    winkel_order_regels: WeekRegel[];
}
export const WEEKORDER_KOLOMMEN = 'id, nummer, contact_naam, contact_email, contact_telefoon, opmerking, wensen, '
    + 'winkel_order_regels!inner(id, naam, aantal, klaar_op, klaargezet_at, opgehaald_at, alcohol, event_id, artikel_id)';
/** Zo ver vooruit kijkt de week: allergieën vraag je op tijd na. */
export const WEKEN_VOORUIT_DAGEN = 14;

const DATUM = new Intl.DateTimeFormat('nl-NL', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' });
export const langeDag = (dag: string) => { const t = DATUM.format(new Date(`${dag}T12:00:00Z`)); return t.charAt(0).toUpperCase() + t.slice(1); };
const naamVan = (o: Pick<WeekOrder, 'contact_naam' | 'nummer'>) => o.contact_naam?.trim() || o.nummer;
const watVan = (regels: readonly WeekRegel[]) => regels.map((r) => (r.aantal === 1 ? r.naam : `${r.aantal}× ${r.naam}`)).join(', ');

/** Wat er per ophaaldag nog gemaakt moet worden. Drank en wat al klaarstaat hoeft niet. */
function teMaken(o: WeekOrder): Map<string, WeekRegel[]> {
    const dagen = new Map<string, WeekRegel[]>();
    /* De database geeft de regels in wisselende volgorde. Vast op nummer, anders hoort de dag die hij bij taak 1 koos straks bij een andere taak. */
    for (const r of [...o.winkel_order_regels].sort((a, b) => a.id - b.id)) {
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
export interface KlusRij { id: number; text: string | null; dagen: number | null; status: string | null; batch_key: string | null; completed_at?: string | null; duration_min?: number | null }
export const KLUS_KOLOMMEN = 'id, text, dagen, status, batch_key, completed_at, duration_min';
/** Filter voor PostgREST: alleen de taken van het kantoor. */
export const KANTOORTAKEN = 'batch_key.like."bestelling:*",batch_key.like."allergie:*",batch_key.like."bestelronde:*"';
export const allergieSleutel = (orderId: number) => `allergie:${orderId}`;
export const rondeSleutel = (leverancierId: number, dag: string) => `bestelronde:${leverancierId}:${dag}`;
/** Een kleine taak binnen een klus, uit een stap bij het gerecht. In `tekst` staat voor hoeveel van wat. */
export interface KlusStap { nr: number; tekst: string; /** null = die tijd staat nergens. */ minuten: number | null; /** Zoveel dagen vóór de maakdag moet hij beginnen, volgens de tijden die wél in het recept staan. */ eerder: number; /** Hier of verderop staat een stap zonder tijd: `eerder` is dan het minste. */ onzeker?: true }
export interface KlusVoorstel {
    sleutel: string; orderId: number; titel: string; wat: string; ophaaldag: string; /** Voorgestelde dag om het te maken. */ dag: string; /** Van vandaag tot en met de ophaaldag. */ dagen: string[];
    /** De kleine taken. Leeg = bij geen enkel gerecht staan stappen; dan is het één klus. */
    stappen?: KlusStap[];
}
export interface Keukenklus { id: number; orderId: number; ophaaldag: string; dag: string; tekst: string; klaar: boolean; /** Alleen bij een kleine taak uit een verdeelde klus. */ nr?: number; /** null = tijd nog invullen. */ minuten?: number | null }

export const klusSleutel = (orderId: number, ophaaldag: string) => `bestelling:${orderId}:${ophaaldag}`;
/** Zo heet het in de melding als de stappen bij de gerechten niet te lezen waren; verdelen kan dan niet. */
export const STAPPEN_MIST = 'de stappen bij de gerechten';
/** Een kleine taak heeft de sleutel van zijn klus met een nummer erachter. */
export const stapSleutel = (sleutel: string, nr: number) => `${sleutel}:${nr}`;
/** De sleutel van de hele klus, ook als dit er een kleine taak uit is. */
export const heleSleutel = (sleutel: string) => sleutel.replace(/^(bestelling:\d+:\d{4}-\d{2}-\d{2}):\d+$/, '$1');
/** Filter voor PostgREST: de klus van een bestelling, in één stuk of verdeeld in kleine taken. */
export const klusFilter = (orderId: number, ophaaldag: string) => { const k = klusSleutel(orderId, ophaaldag); return `batch_key.eq."${k}",batch_key.like."${k}:*"`; };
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

/**
 * De regels van één dag in kleine taken, één per stap die bij het gerecht staat. Een regel zonder stappen is zelf één taak. `eerder` volgt uit de
 * bekende tijden: na deze stap komt nog zoveel werk en wachten. Meer dan een halve dag = de dag ervoor beginnen.
 */
function kleineTaken(regels: readonly WeekRegel[], bron: ArtikelStappen): KlusStap[] {
    const groepen = new Map<string, { regels: WeekRegel[]; stappen: GerechtStap[] }>();
    for (const r of regels) {
        const g = r.artikel_id ? bron.get(r.artikel_id) : undefined, sleutel = g?.gerechtId ?? `regel-${r.id}`;
        const al = groepen.get(sleutel);
        if (al) al.regels.push(r); else groepen.set(sleutel, { regels: [r], stappen: g?.stappen ?? [] });
    }
    if (![...groepen.values()].some((g) => g.stappen.length)) return [];
    const uit: KlusStap[] = [];
    for (const g of groepen.values()) {
        const wat = watVan(g.regels);
        if (!g.stappen.length) { uit.push({ nr: uit.length + 1, tekst: wat, minuten: null, eerder: 0 }); continue; }
        const som = (l: readonly GerechtStap[]) => l.reduce((n, x) => n + (x.minuten ?? 0), 0);
        g.stappen.forEach((x, i) => {
            /* Bouwstenen kunnen naast elkaar; het gerecht zelf komt erna. */
            const straks = g.stappen.slice(i).filter((y) => y.deel === x.deel || (x.deel !== null && y.deel === null));
            uit.push({ nr: uit.length + 1, tekst: `${wat} · ${x.tekst}`, minuten: x.minuten, eerder: Math.round(som(straks) / 1440), ...(straks.some((y) => y.minuten === null) ? { onzeker: true as const } : {}) });
        });
    }
    return uit;
}

/** Alle kleine taken staan voorgesteld op dezelfde dag; hij schuift zelf. Zegt het recept dat iets eerder moet beginnen (pekelen, garen), dan is dit de uiterste dag. */
export const uiterlijkBeginnen = (s: Pick<KlusStap, 'eerder'>, maken: string): string | null => (s.eerder ? plusDagen(maken, -s.eerder) : null);

export function klusVoorstellen(orders: readonly WeekOrder[], bestaand: readonly KlusRij[], vandaag: string, bron: ArtikelStappen = new Map()): KlusVoorstel[] {
    const al = new Set(bestaand.map((k) => heleSleutel(k.batch_key ?? '')));
    const tot = eindeVanWeek(vandaag);
    return orders.flatMap((o) => [...teMaken(o)].flatMap(([ophaaldag, regels]) => {
        const sleutel = klusSleutel(o.id, ophaaldag);
        if (ophaaldag < vandaag || al.has(sleutel)) return [];
        const dag = maakdag(ophaaldag, vandaag);
        if (dag > tot) return [];
        const dagen: string[] = [];
        for (let d = vandaag; d <= ophaaldag; d = plusDagen(d, 1)) dagen.push(d);
        const stappen = kleineTaken(regels, bron);
        return [{ sleutel, orderId: o.id, titel: naamVan(o), wat: watVan(regels), ophaaldag, dag, dagen, ...(stappen.length ? { stappen } : {}) }];
    })).sort((a, b) => a.dag.localeCompare(b.dag) || a.ophaaldag.localeCompare(b.ophaaldag) || a.titel.localeCompare(b.titel, 'nl'));
}

/** De kleine taken van één klant blijven bij elkaar, op volgorde. */
const klant = (k: Pick<Keukenklus, 'tekst'>) => k.tekst.split(': ')[0];

/** De klussen die verdeeld zijn. "Niet nodig" (skipped) staat er niet meer bij. */
export function keukenklussen(rijen: readonly KlusRij[]): Keukenklus[] {
    return rijen.flatMap((r) => {
        const m = /^bestelling:(\d+):(\d{4}-\d{2}-\d{2})(?::(\d{1,3}))?$/.exec(r.batch_key ?? '');
        if (!m || r.status === 'skipped') return [];
        return [{
            id: r.id, orderId: Number(m[1]), ophaaldag: m[2], dag: plusDagen(m[2], -Math.max(0, r.dagen ?? 0)), tekst: r.text ?? 'Klus', klaar: r.status === 'done',
            ...(m[3] ? { nr: Number(m[3]), minuten: r.duration_min || null } : {}),
        }];
    }).sort((a, b) => a.dag.localeCompare(b.dag) || klant(a).localeCompare(klant(b), 'nl') || a.orderId - b.orderId || a.ophaaldag.localeCompare(b.ophaaldag) || (a.nr ?? 0) - (b.nr ?? 0) || a.tekst.localeCompare(b.tekst, 'nl'));
}

/** Wat er nog opgehaald wordt, als klussleutel. Opgehaald, verzet of geannuleerd staat er niet meer bij. */
export const komendeSleutels = (orders: readonly WeekOrder[]): Set<string> =>
    new Set(orders.flatMap((o) => o.winkel_order_regels.filter((r) => !r.opgehaald_at).map((r) => klusSleutel(o.id, r.klaar_op.slice(0, 10)))));

/** De verdeelde klussen van bestellingen die nog komen. Is de bestelling weg, dan is de klus dat ook. */
export function lopendeKlussen(orders: readonly WeekOrder[], taken: readonly KlusRij[]): Keukenklus[] {
    const komt = komendeSleutels(orders);
    return keukenklussen(taken).filter((k) => komt.has(klusSleutel(k.orderId, k.ophaaldag)));
}

/* ── Opdrachten ────────────────────────────────────────────────────────── */

export interface OpdrachtRij { id: number; name: string | null; date: string; guests: number | null }
export interface PrepTelRij { event_id: number; qty_source: string | null; status: string | null; batch_key: string | null }
/** Een opdracht die eraan komt. `taken` komen uit de stappen bij de gerechten, `eigen` heeft hij er zelf bij gezet. */
export interface WeekOpdracht { id: number; naam: string; dag: string; gasten: number | null; taken: number; eigen: number }

export function weekOpdrachten(rijen: readonly OpdrachtRij[], taken: readonly PrepTelRij[]): WeekOpdracht[] {
    const van = (id: number) => taken.filter((t) => t.event_id === id && t.status !== 'skipped' && !isKantoorTaak(t.batch_key));
    return rijen.map((e) => {
        const alle = van(e.id), uitRecept = alle.filter((t) => t.qty_source === 'server_recipe').length;
        return { id: e.id, naam: e.name?.trim() || 'Opdracht zonder naam', dag: e.date.slice(0, 10), gasten: e.guests && e.guests > 0 ? e.guests : null, taken: uitRecept, eigen: alle.length - uitRecept };
    }).sort((a, b) => a.dag.localeCompare(b.dag) || a.naam.localeCompare(b.naam, 'nl') || a.id - b.id);
}
/** Er staat nog geen enkele taak bij: noch uit de gerechten, noch zelf bedacht. */
export const nogVoorbereiden = (o: Pick<WeekOpdracht, 'taken' | 'eigen'>) => o.taken + o.eigen === 0;

/* ── Allergieën ────────────────────────────────────────────────────────── */

export interface AllergieVraag { orderId: number; nummer: string; naam: string; dag: string; wat: string; email: string | null; telefoon: string | null; hoe: 'mail' | 'bel' | 'niets'; /** De dag waarop het gevraagd is. */ gevraagd: string | null }

/** Vanaf zoveel stuks van één ding is het eten voor een groep; bij een los product vragen we niets. */
const GROEP = 4;

/** Een productnaam ("12× Schaal met sesam: prijs volgt") zegt niets over de klant: alleen wat erachter staat telt. */
function zonderNamen(o: WeekOrder): string {
    const namen = o.winkel_order_regels.map((r) => `${r.naam.replace(PRIJS_VOLGT_NAAM, '')}:`).sort((a, b) => b.length - a.length);
    return (o.opmerking ?? '').split('\n').map((regel) => {
        const na = regel.replace(/^\d+× /, ''), naam = na === regel ? undefined : namen.find((n) => na.startsWith(n));
        return naam ? na.slice(naam.length) : regel;
    }).join('\n');
}
const ietsBekend = (o: WeekOrder) => Boolean(o.wensen && (o.wensen.allergenen.length || o.wensen.glutenvrij > 0 || o.wensen.overig.length)) || TEKST_LETOP.test(zonderNamen(o));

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

export type StapId = 'klussen' | 'opdrachten' | 'bestellen' | 'aanvullen' | 'allergie';
export interface Stap { id: StapId; titel: string; zin: string; open: number; /** De bron was niet te lezen: we weten niet of hier iets te doen is. */ onbekend?: true }
export interface StapTelling {
    voorstellen: number; verdeeld: number; teBestellen: number; bijnaOp: number; allergie: number;
    /** Ingrediënten zonder koppeling: wat daarvoor nodig is, staat niet in het bestelvoorstel. */
    ongekoppeld?: number;
    /** Opdrachten zonder voorbereiding, en die waar hij al staat. */
    opdrachten?: number; voorbereid?: number;
}

const tel = (n: number, een: string, meer: string) => `${n} ${n === 1 ? een : meer}`;

/** `nietGelezen`: de stappen waarvan de bron niet te lezen was. Die krijgen geen vinkje. */
export function weekstappen(t: StapTelling, nietGelezen: ReadonlySet<StapId> = new Set()): Stap[] {
    const los = t.ongekoppeld ?? 0, opdrachten = t.opdrachten ?? 0, koppel = tel(los, 'ingrediënt', 'ingrediënten');
    const stappen: Stap[] = [
        { id: 'klussen', titel: 'Keukenklussen verdelen', open: t.voorstellen, zin: t.voorstellen ? `${tel(t.voorstellen, 'bestelling', 'bestellingen')} nog verdelen` : t.verdeeld ? `${tel(t.verdeeld, 'klus', 'klussen')} verdeeld` : 'Niets te maken deze week' },
        { id: 'opdrachten', titel: 'Opdrachten voorbereiden', open: opdrachten, zin: opdrachten ? `${tel(opdrachten, 'opdracht', 'opdrachten')} zonder voorbereiding` : t.voorbereid ? `${tel(t.voorbereid, 'opdracht', 'opdrachten')} voorbereid` : 'Geen opdrachten de komende twee weken' },
        {
            id: 'bestellen', titel: 'Bestellen', open: t.teBestellen || (los ? 1 : 0),
            zin: t.teBestellen ? `${tel(t.teBestellen, 'voorstel', 'voorstellen')} nakijken${los ? `, ${koppel} niet gekoppeld` : ''}` : los ? `${koppel} niet gekoppeld: het voorstel is niet compleet` : 'Niets te bestellen',
        },
        { id: 'aanvullen', titel: 'Aanvullen wat bijna op is', open: t.bijnaOp, zin: t.bijnaOp ? `${tel(t.bijnaOp, 'product raakt', 'producten raken')} op` : 'Er raakt niets op' },
        { id: 'allergie', titel: 'Navragen over allergieën', open: t.allergie, zin: t.allergie ? `Bij ${tel(t.allergie, 'bestelling', 'bestellingen')} niets bekend` : 'Alles bekend of gevraagd' },
    ];
    return stappen.map((x) => (nietGelezen.has(x.id) ? { ...x, open: 0, onbekend: true as const, zin: 'Kon niet gelezen worden' } : x));
}
