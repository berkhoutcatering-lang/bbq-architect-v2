/**
 * De standen voor één foto en de grenzen die de software bewaakt.
 * Wie de standen ook kiest (AI of een mens): buiten de grens wordt afgekapt en
 * gemeld, en bij alles wat geen drank is blijft de verzadiging 1,00.
 */
export type Productsoort = 'drank' | 'kaas' | 'vlees' | 'onbekend';

/** Kader als deel van de foto (0 tot 1), zodat het bij elke maat klopt. */
export interface Kader { x: number; y: number; b: number; h: number }

export interface Bewerkstanden {
    /** Leeg = nog onbekend: dan overal gelijk licht en niet rechtzetten. */
    product: Kader | null;
    /** Hoogte van het etiket als deel van de foto; daar blijft de kleur met rust. */
    etiket: { y0: number; y1: number } | null;
    /** Plek die wit of grijs hoort te zijn, als deel van de foto. */
    neutraal: { x: number; y: number } | null;
    witbalans: number;
    /** In stops. */
    lichtProduct: number;
    /** In stops. */
    lichtAchtergrond: number;
    schaduw: number;
    verzadiging: number;
}

export const GRENZEN = {
    witbalans: [0, 0.75], lichtProduct: [-0.5, 1.5], lichtAchtergrond: [-0.5, 0.5], schaduw: [0, 0.3], verzadiging: [0.95, 1.15],
} as const;
/** Wat er gebeurt als een stand ontbreekt of geen getal is: niets veranderen. */
const NEUTRAAL = { witbalans: 0, lichtProduct: 0, lichtAchtergrond: 0, schaduw: 0, verzadiging: 1 } as const;
const NAAM: Record<keyof typeof GRENZEN, string> = {
    witbalans: 'Witbalans', lichtProduct: 'Licht op het product', lichtAchtergrond: 'Licht op de achtergrond', schaduw: 'Schaduw', verzadiging: 'Verzadiging',
};
const nl = (n: number) => n.toFixed(2).replace('.', ',');
const deel = (n: number) => Math.min(1, Math.max(0, n));

export function begrensStanden(s: Bewerkstanden, soort: Productsoort): { standen: Bewerkstanden; meldingen: string[] } {
    const uit = { ...s }, meldingen: string[] = [];
    for (const k of Object.keys(GRENZEN) as (keyof typeof GRENZEN)[]) {
        const [min, max] = GRENZEN[k];
        if (!Number.isFinite(s[k])) {
            uit[k] = NEUTRAAL[k];
            meldingen.push(`${NAAM[k]} ontbreekt en is niet toegepast.`);
        } else if (s[k] < min || s[k] > max) {
            uit[k] = Math.min(max, Math.max(min, s[k]));
            meldingen.push(`${NAAM[k]} ${nl(s[k])} valt buiten de grens en is ${nl(uit[k])} geworden.`);
        }
    }
    if (soort !== 'drank') uit.verzadiging = 1;
    if (s.product) {
        const x = deel(s.product.x), y = deel(s.product.y);
        uit.product = { x, y, b: deel(s.product.x + s.product.b) - x, h: deel(s.product.y + s.product.h) - y };
    }
    return { standen: uit, meldingen };
}

/** Welke productsoort bij het type in de winkel hoort. Wat we niet zeker weten, is onbekend. */
export function soortVanProduct(type: string | null): Productsoort {
    if (type === 'bier' || type === 'wijn') return 'drank';
    if (type === 'kaas') return 'kaas';
    if (type === 'vleeswaar' || type === 'worst') return 'vlees';
    return 'onbekend';
}

/** Voorzichtige vaste standen zolang de Fotokijker er niet is: iets meer licht, verder niets aan de kleur. */
export const VASTE_STANDEN: Bewerkstanden = {
    product: null, etiket: null, neutraal: null, witbalans: 0, lichtProduct: 0.35, lichtAchtergrond: 0.35, schaduw: 0.08, verzadiging: 1,
};
