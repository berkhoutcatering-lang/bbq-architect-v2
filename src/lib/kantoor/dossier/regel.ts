/**
 * Elke factuurregel een bestemming: REGEL-01, 02 en 08. Zuiver.
 */
import type { Factuurregel } from './lees';

export type Regelsoort = 'handelswaar' | 'ingredient' | 'verpakking' | 'dienst' | 'transport' | 'korting' | 'emballage' | 'apparatuur';

/** Alleen aan het begin van de regel, eventueel na een code: "Testbier fust 20L, statiegeld 30,00" is bier. */
const BEGIN = String.raw`^\W*(?:\S*\d\S*\s+)?(?:(?:geleverde|retour)\s+)?`;
const EMBALLAGE = String.raw`(?:statiegeld|emballage|leeggoed|krat(?:ten)?\s*(?:statiegeld|leeg)|(?:leeg|lege)\s+(?:fust|krat)(?:t?en)?|fust(?:en)?\s+leeg)\b`;

/** Vracht, kosten, korting of statiegeld: geen product, dus een aantal of prijs per stuk hoeft er niet te staan. */
export function isBijkomend(regeltekst: string): boolean {
    return new RegExp(`${BEGIN}(?:${EMBALLAGE}|(?:vracht|verzend|transport|bezorg)(?:ing|kosten)?\\b|\\p{L}*kosten\\b|\\p{L}*toeslag\\b|\\p{L}*korting\\b)`, 'iu').test(regeltekst);
}

/** Vaste woorden voor de soorten die je aan de omschrijving herkent. Software vóór AI (H5). */
const WOORDEN: { soort: Regelsoort; woord: RegExp }[] = [
    { soort: 'emballage', woord: new RegExp(BEGIN + EMBALLAGE, 'i') },
    { soort: 'transport', woord: /\b(vracht|verzend|transport|bezorg|levering ?kosten)\w*/i },
    { soort: 'korting', woord: /\b(korting|discount)\b/i },
];

export type Soortuitslag = { soort: Regelsoort; herkomst: 'bevestigd' | 'regel' | 'ai_voorstel' } | { soort: null; vraag: string };

/** REGEL-01: eerst de eerder bevestigde soort, dan vaste woorden, dan een AI-voorstel; bij twijfel tussen twee: vraag. */
export function regelsoort(
    r: Pick<Factuurregel, 'omschrijving' | 'leverancierscode' | 'regeltotaalCents'>,
    bevestigd: Map<string, Regelsoort>,
    ai: ((o: string) => Regelsoort[]) | null,
): Soortuitslag {
    if (r.leverancierscode && bevestigd.has(r.leverancierscode)) return { soort: bevestigd.get(r.leverancierscode)!, herkomst: 'bevestigd' };
    const hits = WOORDEN.filter((w) => w.woord.test(r.omschrijving)).map((w) => w.soort);
    // Een vol fust is bier dat geteld moet worden, een leeg fust is statiegeld. Dat raden we niet, ook de AI niet.
    if (/\bfust(en)?\b/i.test(r.omschrijving) && !hits.includes('emballage')) return { soort: null, vraag: `is "${r.omschrijving}" een vol fust of statiegeld?` };
    if (hits.length === 1) return { soort: hits[0], herkomst: 'regel' };
    if (hits.length > 1) return { soort: null, vraag: `is "${r.omschrijving}" ${hits.join(' of ')}?` };
    if (!ai) return { soort: null, vraag: `welke soort is "${r.omschrijving}"?` };
    const v = ai(r.omschrijving);
    // Emballage wordt nooit geteld. Dat zet de AI niet alleen vast.
    if (v.length === 1 && v[0] === 'emballage') return { soort: null, vraag: `is "${r.omschrijving}" emballage (dan wordt het niet geteld)?` };
    if (v.length === 1) return { soort: v[0], herkomst: 'ai_voorstel' };
    return { soort: null, vraag: `is "${r.omschrijving}" ${v.join(' of ')}?` };
}

/** Alleen fysieke goederen worden geteld. */
export const WORDT_GETELD: Regelsoort[] = ['handelswaar', 'ingredient', 'verpakking', 'apparatuur'];

/* ---------- REGEL-02 Voorraadselecteur: welke werkbonnen ---------- */

export interface Wat_nieuw { varianten: number; nieuwArtikel: boolean; prijsAnders: boolean; heeftGoedgekeurdeFoto: boolean; kaartAnders: boolean }
export type Team = 'Ontvangst' | 'Prijs' | 'Studio' | 'Etalage';

/** Alleen de bonnen die nodig zijn. Twee mogelijke varianten: geen werkbon tot de variant bevestigd is. */
export function werkbonnen(w: Wat_nieuw): Team[] | { wacht: string } {
    if (w.varianten > 1) return { wacht: 'twee mogelijke varianten: eerst bevestigen' };
    const uit: Team[] = ['Ontvangst'];
    if (w.nieuwArtikel || w.prijsAnders) uit.push('Prijs');
    if (!w.heeftGoedgekeurdeFoto) uit.push('Studio');
    if (w.nieuwArtikel || w.kaartAnders) uit.push('Etalage');
    return uit;
}

/** Wat elk team te zien krijgt (H5, "Wat wel en niet meegaat"). */
export const VELDEN: Record<Team, string[]> = {
    Ontvangst: ['levering', 'artikel', 'variant', 'verwacht_aantal', 'eenheid', 'plek', 'eerder_ontvangen'],
    Prijs: ['netto_prijs', 'korting', 'verpakking', 'kostencomponenten', 'btw', 'vorige_prijsversie'],
    Studio: ['artikel', 'variant', 'verpakking', 'fotoversie', 'bronbeeld'],
    Etalage: ['artikel', 'variant', 'prijsversie', 'beeldversie'],
};

export function werkbon(team: Team, alles: Record<string, unknown>): Record<string, unknown> {
    return Object.fromEntries(VELDEN[team].filter((k) => k in alles).map((k) => [k, alles[k]]));
}

/* ---------- REGEL-08 Kostenverdeler ---------- */

/**
 * Vracht naar het bedrag van de productregels (besluit B9). Afronden op centen
 * zo dat het totaal precies klopt: de laatste cent gaat naar de grootste rest.
 */
export function verdeelVracht(vrachtCents: number, productregels: { nr: number; cents: number }[]): { verdeling: { nr: number; cents: number }[]; onverdeeld: number } {
    const som = productregels.reduce((s, r) => s + r.cents, 0);
    if (productregels.length === 0 || som <= 0) return { verdeling: [], onverdeeld: vrachtCents };
    const ruw = productregels.map((r) => ({ nr: r.nr, exact: (vrachtCents * r.cents) / som }));
    const verdeling = ruw.map((r) => ({ nr: r.nr, cents: Math.floor(r.exact) }));
    let rest = vrachtCents - verdeling.reduce((s, r) => s + r.cents, 0);
    const volgorde = ruw.map((r, i) => ({ i, frac: r.exact - Math.floor(r.exact) })).sort((a, b) => b.frac - a.frac);
    for (const v of volgorde) { if (rest <= 0) break; verdeling[v.i].cents += 1; rest -= 1; }
    return { verdeling, onverdeeld: 0 };
}
