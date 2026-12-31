/** Ruimte tussen een stip en de rand van zijn vak, als deel van de hele as. */
const RAND = 0.03;

/**
 * Plek op een as van 0 tot 1 waarbij de grens altijd in het midden ligt.
 * Onder de grens valt in de eerste helft, vanaf de grens in de tweede,
 * altijd met wat ruimte tot de rand.
 */
export function plekInHelft(waarde: number, grens: number, max: number): number {
    const helft = 0.5 - 2 * RAND;
    if (waarde >= grens) return 0.5 + RAND + (max > grens ? Math.min(1, (waarde - grens) / (max - grens)) : 0) * helft;
    return RAND + (grens > 0 ? Math.max(0, waarde) / grens : 0) * helft;
}

/**
 * Hetzelfde voor een as waarop minder beter is, van boven (0) naar beneden (1):
 * tot en met de grens valt in de bovenste helft, daarboven in de onderste.
 */
export function plekOnderGrens(waarde: number, grens: number, max: number): number {
    const helft = 0.5 - 2 * RAND;
    if (waarde <= grens) return RAND + (grens > 0 ? Math.max(0, waarde) / grens : 0) * helft;
    return 0.5 + RAND + (max > grens ? Math.min(1, (waarde - grens) / (max - grens)) : 0) * helft;
}
