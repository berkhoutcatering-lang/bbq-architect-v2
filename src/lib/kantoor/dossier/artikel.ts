/**
 * Product en verpakking herkennen: ART-01 t/m 06. Zuiver.
 * Een barcode komt alleen uit een scan bij het uitpakken (huisregel).
 */
import { inhoudInNaam, naamGelijkenis, verpakkingInNaam } from '@/lib/voorraad/invoer';
import { verouder, type Register } from './register';

export interface Variant { id: string; artikelId: string; naam: string; verpakking: 'fles' | 'blik' | 'vat' | 'overig'; inhoudCl: number | null; barcode: string | null }
export interface Koppeling { leverancierId: string; code: string; variantId: string; factor: number; actief: boolean }

/* ---------- ART-01 Barcodezoeker ---------- */

/** Zoekt alleen met een gescande barcode. Eén treffer = die variant; anders kandidaten, niets koppelen. */
export function zoekOpBarcode(scan: { code: string; gescand: boolean }, varianten: Variant[]): { variant: Variant } | { kandidaten: Variant[] } {
    if (!scan.gescand) return { kandidaten: [] };
    const hit = varianten.filter((v) => v.barcode === scan.code);
    return hit.length === 1 ? { variant: hit[0] } : { kandidaten: hit };
}

/* ---------- ART-02 Artikelzoeker ---------- */

export function zoekOpCode(leverancierId: string, code: string | null, koppelingen: Koppeling[], varianten: Variant[]): { variant: Variant; factor: number } | null {
    if (!code) return null;
    const k = koppelingen.find((x) => x.actief && x.leverancierId === leverancierId && x.code === code);
    const v = k && varianten.find((x) => x.id === k.variantId);
    return k && v ? { variant: v, factor: k.factor } : null;
}

/* ---------- ART-03 Naamvergelijker ---------- */

export const BOVENGRENS = 0.9; // voorstel, na de proef bij te stellen
export const ONDERGRENS = 0.7;

export type Naamuitslag =
    | { soort: 'treffer'; variant: Variant; score: number }
    | { soort: 'nieuwe_variant'; artikelId: string; reden: string }
    | { soort: 'twijfel'; kandidaten: Variant[] }
    | { soort: 'nieuw' };

/** Waarom deze variant het niet kan zijn. Wat er niet staat, spreekt niets tegen. */
function botst(naam: string, v: Variant): string | null {
    const vp = verpakkingInNaam(naam); const cl = inhoudInNaam(naam);
    if (vp && v.verpakking !== 'overig' && vp !== v.verpakking) return `${vp} in plaats van ${v.verpakking}`;
    if (cl !== null && v.inhoudCl !== null && cl !== v.inhoudCl) return `${cl} cl in plaats van ${v.inhoudCl} cl`;
    return null;
}

/**
 * Een treffer is alleen zeker als de naam sterk lijkt, de verpakking op het papier staat en er precies één past.
 * Zegt het papier niet of het blik of fles is, of passen er twee even goed, dan is het twijfel: die beslist Mathijs.
 */
export function vergelijkNaam(naam: string, varianten: Variant[]): Naamuitslag {
    const vp = verpakkingInNaam(naam);
    // Verpakking en maat eruit: die vergelijken we apart.
    const kaal = (n: string) => n.replace(/\b(?:blik|fles|vat|fust)\w*\b|\b(?:cans?|bottles?|kegs?)\b/gi, ' ').replace(/(?:\d+\s*[x×]\s*)?\d+(?:[.,]\d+)?\s*(?:cl|ml|l|liter)\b/gi, ' ');
    const scores = varianten.map((v) => ({ v, s: naamGelijkenis(kaal(naam), kaal(v.naam)) })).sort((a, b) => b.s - a.s);
    if (!scores.length || scores[0].s < ONDERGRENS) return { soort: 'nieuw' };
    const twijfel = { soort: 'twijfel' as const, kandidaten: scores.filter((x) => x.s >= ONDERGRENS && !botst(naam, x.v)).map((x) => x.v) };
    if (scores[0].s < BOVENGRENS) return twijfel.kandidaten.length ? twijfel : { soort: 'nieuw' };
    const top = scores.filter((x) => x.s === scores[0].s);
    const past = top.filter((x) => !botst(naam, x.v));
    /* Twee verschillende bieren die even goed lijken: dan weten we ook niet waarvan dit een variant is. */
    if (!past.length) return new Set(top.map((x) => x.v.artikelId)).size === 1 ? { soort: 'nieuwe_variant', artikelId: top[0].v.artikelId, reden: botst(naam, top[0].v)! } : { soort: 'twijfel', kandidaten: top.map((x) => x.v) };
    if (past.length === 1 && vp && past[0].v.verpakking === vp) return { soort: 'treffer', variant: past[0].v, score: past[0].s };
    return twijfel;
}

/* ---------- ART-04 Verpakkingslezer ---------- */

export type Omrekening = { stuks: number; factor: number; bron: 'koppeling' | 'factuur' } | { vraag: string };

/** Factor uit de bevestigde koppeling; anders wat de factuur zelf zegt (concept); anders vragen bij het uitpakken. Nooit aannemen. */
export function rekenOm(aantal: number, eenheid: string | null, f: { koppeling: number | null; factuurInhoud: number | null }): Omrekening {
    if (eenheid && /^(st|stuk|stuks|fles|flessen|blik|blikken)$/i.test(eenheid)) return { stuks: aantal, factor: 1, bron: 'factuur' };
    if (f.koppeling) return { stuks: aantal * f.koppeling, factor: f.koppeling, bron: 'koppeling' };
    if (f.factuurInhoud) return { stuks: aantal * f.factuurInhoud, factor: f.factuurInhoud, bron: 'factuur' };
    return { vraag: `hoeveel stuks zitten er in één ${eenheid ?? 'eenheid'}? Tel het bij het uitpakken` };
}

/* ---------- ART-05 Productbeheerder ---------- */

export function bevestigVariant(kandidaten: Variant[], bevestigdDoorTeller: boolean): { status: 'bevestigd'; variant: Variant } | { status: 'concept'; keuzeVoor: 'mathijs' | 'teller' } {
    if (kandidaten.length > 1) return { status: 'concept', keuzeVoor: 'mathijs' };
    if (kandidaten.length === 1 && bevestigdDoorTeller) return { status: 'bevestigd', variant: kandidaten[0] };
    return { status: 'concept', keuzeVoor: 'teller' };
}

/* ---------- ART-06 Stamkaartbeheerder ---------- */

export interface Artikelversie { artikelId: string; versie: number; naam: string; verpakking: string; inhoudCl: number | null; btwPct: number; alcoholPct: number | null; barcode: null; verkoopActief: false }

/** Maakt artikelversie 1 als concept. Barcode leeg tot de scan; verkoop staat uit. */
export function maakArtikelversie(c: { artikelId: string; naam: string; verpakking: string; inhoudCl: number | null; btwPct: number; alcoholPct: number | null; bevestigd: boolean }): Artikelversie | null {
    if (!c.bevestigd) return null;
    return { artikelId: c.artikelId, versie: 1, naam: c.naam, verpakking: c.verpakking, inhoudCl: c.inhoudCl, btwPct: c.btwPct, alcoholPct: c.alcoholPct, barcode: null, verkoopActief: false };
}

/** Een foute koppeling terugdraaien: open voorstellen worden verouderd; voorraad verplaatst nooit vanzelf (N14). */
export function draaiKoppelingTerug(reg: Register, dossierId: string, object: string): { verouderd: string[]; voorraadMutaties: 0 } {
    const { verouderd } = verouder(reg, dossierId, (t) => t.object === object);
    return { verouderd, voorraadMutaties: 0 };
}
