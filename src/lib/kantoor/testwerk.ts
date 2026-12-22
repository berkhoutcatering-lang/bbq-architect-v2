/**
 * Testwerk dat nog in de live database staat (een nagemaakte factuur van 20 dec 2026).
 * Het blijft bewaard, maar hoort niet op een scherm en wordt niet gelezen.
 * Alleen op dit vaste merk: het woord "test" komt ook bij echte afzenders voor.
 */
export const isTestwerk = (titel: string | null | undefined): boolean => /TEST kantoor\b.*\(niet echt\)/.test(titel ?? '');
