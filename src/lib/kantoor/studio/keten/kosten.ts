/**
 * Kostenschatting van de Studio (de Kostenteller van Onderhoud meet het straks echt).
 * Prijzen in USD; omgerekend naar euro met een vaste koers.
 */
import { USD_NAAR_EUR } from './studio';
import { SERPER_PRIJS_USD } from './beeldzoeker';

/** Claude Haiku (Fotozoeker): per miljoen tokens, plus per webzoekopdracht. */
export const FOTOZOEKER_PRIJS = { in: 1, uit: 5, perZoekopdracht: 0.01 } as const;

export function zoekKosten(tokens: { in: number; uit: number }, zoekopdrachten: number): number {
    const usd = (tokens.in * FOTOZOEKER_PRIJS.in + tokens.uit * FOTOZOEKER_PRIJS.uit) / 1e6 + zoekopdrachten * FOTOZOEKER_PRIJS.perZoekopdracht;
    return +(usd * USD_NAAR_EUR).toFixed(3);
}

/** Beeldzoeker: Serper per zoekopdracht plus één Claude Sonnet-keuze. */
export function beeldKosten(tokens: { in: number; uit: number }, zoekopdrachten: number): number {
    const usd = (tokens.in * 3 + tokens.uit * 15) / 1e6 + zoekopdrachten * SERPER_PRIJS_USD;
    return +(usd * USD_NAAR_EUR).toFixed(3);
}
