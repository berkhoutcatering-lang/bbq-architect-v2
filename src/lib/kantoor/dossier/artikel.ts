/**
 * Product en verpakking herkennen: ART-01 t/m 06. Zuiver.
 * Een barcode komt alleen uit een scan bij het uitpakken (huisregel).
 */
import { naamGelijkenis } from '@/lib/voorraad/invoer';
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

export function verpakkingVan(naam: string): Variant['verpakking'] | null {
    if (/\bblik(je|ken)?\b|\bcan\b/i.test(naam)) return 'blik';
    if (/\bfles(je|sen)?\b|\bbottle\b|\b\d{2}\s?cl\b/i.test(naam)) return 'fles';
    if (/\bvat\b|\bfust\b/i.test(naam)) return 'vat';
    return null;
}

export type Naamuitslag =
    | { soort: 'treffer'; variant: Variant; score: number }
    | { soort: 'nieuwe_variant'; artikelId: string; reden: string }
    | { soort: 'twijfel'; kandidaten: Variant[] }
    | { soort: 'nieuw' };

/** Boven de bovengrens met dezelfde verpakking: treffer. Zelfde naam, andere verpakking: nieuwe variant ter bevestiging. */
export function vergelijkNaam(naam: string, varianten: Variant[]): Naamuitslag {
    const vp = verpakkingVan(naam);
    // Verpakkingswoord eruit (dat vergelijken we apart) en "33 cl" gelijk aan "33cl".
    const kaal = (n: string) => n.replace(/\b(blik|fles)\w*\b/gi, '').replace(/(\d+)\s*(cl|ml|l)\b/gi, '$1$2');
    const scores = varianten.map((v) => ({ v, s: naamGelijkenis(kaal(naam), kaal(v.naam)) })).sort((a, b) => b.s - a.s);
    const beste = scores[0];
    if (!beste || beste.s < ONDERGRENS) return { soort: 'nieuw' };
    if (beste.s >= BOVENGRENS) {
        if (vp && vp !== beste.v.verpakking) return { soort: 'nieuwe_variant', artikelId: beste.v.artikelId, reden: `${vp} in plaats van ${beste.v.verpakking}` };
        return { soort: 'treffer', variant: beste.v, score: beste.s };
    }
    return { soort: 'twijfel', kandidaten: scores.filter((x) => x.s >= ONDERGRENS).map((x) => x.v) };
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
