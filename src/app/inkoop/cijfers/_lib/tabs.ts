export const TABBLADEN = ['prijzen', 'leveranciers', 'marge', 'web'] as const;
export type Tabblad = (typeof TABBLADEN)[number];
