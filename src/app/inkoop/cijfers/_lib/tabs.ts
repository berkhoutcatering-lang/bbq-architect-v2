export const TABBLADEN = ['prijzen', 'leveranciers', 'marge'] as const;
export type Tabblad = (typeof TABBLADEN)[number];
