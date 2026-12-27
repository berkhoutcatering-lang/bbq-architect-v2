/**
 * Elke factuurregel een bestemming: REGEL-01, 02 en 08. Zuiver.
 */
import type { Factuurregel } from './lees';

export type Regelsoort = 'handelswaar' | 'ingredient' | 'verpakking' | 'dienst' | 'transport' | 'korting' | 'emballage' | 'apparatuur';

/** Vaste woorden per soort. Software vóór AI (H5). */
const WOORDEN: { soort: Regelsoort; woord: RegExp }[] = [
    { soort: 'emballage', woord: /^(statiegeld|emballage|leeggoed|leeg|lege)$/ },
    { soort: 'transport', woord: /^((vracht|verzend|transport|bezorg|levering)(kosten)?|leveringskosten|leverkosten|verzending|bezorging)$/ },
    { soort: 'korting', woord: /^(\p{L}*korting(en)?|discount)$/u },
];
const KOSTEN = /^(\p{L}+kosten|\p{L}*toeslag|milieubijdrage)$/u;
/** Woorden die niets over een product zeggen. Verpakking hoort alleen bij statiegeld: "transport krat 40L" is iets wat je koopt. */
const VULWOORD = /^(art|nr|st|stuks?|per|op|van|voor|totaal|saldo|diverse|geleverde?|retour|order|factuur|btw|eur|euro|x|nl|nederland)$/;
const VERPAKKING = /^(fust|fusten|krat|kratten|fles|flessen|blik|blikken|doos|dozen|tray|trays|pallet|pallets|cl|ml|l|liter)$/;

/** Een los getal, percentage of maat. "7UP" en "V8" zijn namen. */
const GETAL = /^[\d.,%]+(cl|ml|l|kg|gr?|st|x)?[.,]*$/;

/** Vracht, kosten, korting of statiegeld, en verder geen enkel onbekend woord: "10% korting Testbier" is bier. */
function bijregel(tekst: string): { bijkomend: boolean; soorten: Regelsoort[] } {
    const woorden = tekst.toLowerCase().replace(/\d+\s*x\s*\d+/g, ' cl ').split(/[^\p{L}\d.,%]+/u).filter((w) => !GETAL.test(w)).map((w) => w.replace(/[.,%]/g, '')).filter(Boolean);
    const soorten = WOORDEN.filter((s) => woorden.some((w) => s.woord.test(w))).map((s) => s.soort);
    const bekend = (w: string) => WOORDEN.some((s) => s.woord.test(w)) || KOSTEN.test(w) || VULWOORD.test(w)
        // "Fust 20L incl. statiegeld" is een vol fust; "vracht excl. btw" blijft vracht.
        || (soorten.includes('emballage') ? VERPAKKING : /^(incl|excl)$/).test(w);
    /* "Lege blikken 500 ml" koop je om zelf te vullen; er zit geen statiegeld op. */
    const zelfVullen = woorden.some((w) => /^(leeg|lege)$/.test(w)) && woorden.some((w) => /^blik(ken)?$/.test(w)) && !woorden.some((w) => /^(statiegeld|emballage)$/.test(w));
    const bijkomend = !zelfVullen && woorden.every(bekend) && (soorten.length > 0 || woorden.some((w) => KOSTEN.test(w)));
    return { bijkomend, soorten: bijkomend ? soorten : [] };
}
/** Geen product, dus een aantal of prijs per stuk hoeft er niet te staan. */
export const isBijkomend = (regeltekst: string): boolean => bijregel(regeltekst).bijkomend;

export type Soortuitslag = { soort: Regelsoort; herkomst: 'bevestigd' | 'regel' | 'ai_voorstel' } | { soort: null; vraag: string };

/** REGEL-01: eerst de eerder bevestigde soort, dan vaste woorden, dan een AI-voorstel; bij twijfel tussen twee: vraag. */
export function regelsoort(
    r: Pick<Factuurregel, 'omschrijving' | 'leverancierscode' | 'regeltotaalCents'>,
    bevestigd: Map<string, Regelsoort>,
    ai: ((o: string) => Regelsoort[]) | null,
): Soortuitslag {
    if (r.leverancierscode && bevestigd.has(r.leverancierscode)) return { soort: bevestigd.get(r.leverancierscode)!, herkomst: 'bevestigd' };
    const hits = bijregel(r.omschrijving).soorten;
    // Een vol fust is bier dat geteld moet worden, een leeg fust is statiegeld. Dat raden we niet, ook de AI niet.
    if (/\bfust(en)?\b/i.test(r.omschrijving) && !hits.includes('emballage')) return { soort: null, vraag: `is "${r.omschrijving}" een vol fust of statiegeld?` };
    if (hits.length === 1) return { soort: hits[0], herkomst: 'regel' };
    if (hits.length > 1) return { soort: null, vraag: `is "${r.omschrijving}" ${hits.join(' of ')}?` };
    if (!ai) return { soort: null, vraag: `welke soort is "${r.omschrijving}"?` };
    const v = ai(r.omschrijving);
    // Wat niet geteld wordt verdwijnt uit beeld. Dat zet de AI niet alleen vast.
    if (v.length === 1 && !WORDT_GETELD.includes(v[0])) return { soort: null, vraag: `is "${r.omschrijving}" ${v[0]} (dan wordt het niet geteld)?` };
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
