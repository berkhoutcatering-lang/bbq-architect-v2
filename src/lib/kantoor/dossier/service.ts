/**
 * Op locatie (T12): SERVICE-01 t/m 05. Zuiver.
 * De bestaande servicemodus (serviceState.ts, courses) blijft de bron van de gangen.
 */
import { eisCenten, plusDagen, type Persoon } from './basis';
import { isTijd, klok, minuten } from './planning';

/* ---------- SERVICE-01 Draaiboekmaker ---------- */

export interface Draaiboekblok { van: string; tot: string | null; wat: string; wie: string | null }
export interface Draaiboek { event: string; blokken: Draaiboekblok[]; open: string[] }
export const MAX_BLOKKEN = 18; /* past op één A4 */
export function maakDraaiboek(o: { event: string; bevestigd: boolean; begin: string | null; opbouw: { minuten: number | null; wie: string | null }; rondes: { naam: string; naMinuten: number | null; wie: string | null }[]; afbouw: { om: string | null; wie: string | null } }): Draaiboek | { geenDraaiboek: string } {
    if (!o.bevestigd) return { geenDraaiboek: 'het evenement is nog niet bevestigd' };
    if (!isTijd(o.begin)) return { geenDraaiboek: 'er is geen begintijd' };
    if (o.opbouw.minuten === null) return { geenDraaiboek: 'hoe lang duurt de opbouw?' };
    const b = minuten(o.begin), open: string[] = [], met = o.rondes.filter((r) => r.naMinuten !== null).sort((x, y) => x.naMinuten! - y.naMinuten!);
    const blokken: Draaiboekblok[] = [{ van: klok(b - o.opbouw.minuten), tot: o.begin, wat: 'opbouw', wie: o.opbouw.wie }, ...met.map((r) => ({ van: klok(b + r.naMinuten!), tot: null, wat: r.naam, wie: r.wie })), ...(isTijd(o.afbouw.om) ? [{ van: o.afbouw.om, tot: null, wat: 'afbouw', wie: o.afbouw.wie }] : [])];
    open.push(...o.rondes.filter((r) => r.naMinuten === null).map((r) => `${r.naam}: hoe laat?`), ...(isTijd(o.afbouw.om) ? [] : ['afbouw: hoe laat?']), ...blokken.filter((x) => !x.wie).map((x) => `${x.wat}: wie doet dit?`));
    if (blokken.length > MAX_BLOKKEN) open.push(`${blokken.length} blokken passen niet op één pagina`);
    return { event: o.event, blokken, open };
}

/* ---------- SERVICE-02 Uitgifteplanner ---------- */

export interface Ronde { nr: number; gerecht: string; aantal: number | null; afwijkend: { wat: string; aantal: number }[]; uitgegeven: boolean }
export function uitgiftekaart(rondes: Ronde[]): { ronde: { nr: number; gerecht: string; aantal: number; gewoon: number; afwijkend: { wat: string; aantal: number }[] } | null; open: string[] } {
    const nog = rondes.filter((r) => !r.uitgegeven).sort((a, b) => a.nr - b.nr), open = nog.filter((r) => r.aantal === null).map((r) => `ronde ${r.nr} (${r.gerecht}): hoeveel porties?`), r = nog[0];
    if (!r || r.aantal === null) return { ronde: null, open };
    const af = r.afwijkend.reduce((s, x) => s + x.aantal, 0);
    if (af > r.aantal) return { ronde: null, open: [...open, `ronde ${r.nr}: meer afwijkende porties dan porties`] };
    return { ronde: { nr: r.nr, gerecht: r.gerecht, aantal: r.aantal, gewoon: r.aantal - af, afwijkend: r.afwijkend }, open };
}

/* ---------- SERVICE-03 Meerwerkregistrator ---------- */

export interface Meerwerk { id: string; wat: string; aantal: number; prijsCents: number; akkoord: { van: string; op: string } | null; factureerbaar: boolean; door: string }
export function legMeerwerkVast(i: { id: string; wat: string; aantal: number | null; prijsCents: number | null; akkoordVan: string | null; op: string; door: string }): Meerwerk | { nietOpgeslagen: string } {
    if (!i.wat.trim()) return { nietOpgeslagen: 'wat is het?' };
    if (!i.aantal || i.aantal <= 0) return { nietOpgeslagen: 'hoeveel?' };
    if (i.prijsCents === null) return { nietOpgeslagen: 'welke prijs is afgesproken?' };
    const van = i.akkoordVan?.trim() || null;
    return { id: i.id, wat: i.wat.trim(), aantal: i.aantal, prijsCents: eisCenten(i.prijsCents, 'de prijs'), akkoord: van ? { van, op: i.op } : null, factureerbaar: van !== null, door: i.door };
}

/* ---------- SERVICE-04 Restantregistrator ---------- */

export interface Restant { product: string; gram: number; partij: string | null; herleidbaar: boolean; besluit: { wat: string; door: string; op: string } | null; /** Nooit vanzelf. */ verkoopbaar: false }
export function legRestantVast(i: { product: string; gram: number | null; partij: string | null }): Restant | { nietOpgeslagen: string } {
    if (!i.gram || i.gram <= 0) return { nietOpgeslagen: 'hoeveel kwam er terug?' };
    const partij = i.partij?.trim() || null;
    return { product: i.product, gram: i.gram, partij, herleidbaar: partij !== null, besluit: null, verkoopbaar: false };
}
export function beslisRestant(r: Restant, wat: string, door: Persoon, op: string): Restant {
    if (door.rol !== 'mathijs') throw new Error('wat er met een restant gebeurt, beslist alleen Mathijs');
    return { ...r, besluit: { wat, door: door.naam, op } };
}

/* ---------- SERVICE-05 Eventafsluiter ---------- */

export interface Eventverslag { event: string; geleverd: string; incidenten: string[]; afspraken: string[]; door: string; op: string; taken: { event: string; tekst: string }[] }
export function sluitEvent(i: { event: string; geleverd: string; incidenten: string[]; afspraken: string[]; openPunten: string[] }, door: Persoon, op: string): Eventverslag {
    if (door.rol !== 'mathijs') throw new Error('een event rondt alleen Mathijs af');
    if (!i.geleverd.trim()) throw new Error('wat is er geleverd?');
    return { event: i.event, geleverd: i.geleverd, incidenten: i.incidenten, afspraken: i.afspraken, door: door.naam, op, taken: [...new Set(i.openPunten.map((x) => x.trim()).filter(Boolean))].map((tekst) => ({ event: i.event, tekst })) };
}
/** Na een dag zonder afronding komt er één herinnering per event. */
export const afrondHerinneringen = (events: { event: string; dag: string; afgerond: boolean }[], vandaag: string, alGemeld: string[] = []) => events.filter((e) => !e.afgerond && vandaag >= plusDagen(e.dag, 1) && !alGemeld.includes(e.event)).map((e) => ({ event: e.event, tekst: `rond ${e.event} van ${e.dag} af` }));
