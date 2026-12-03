// Keukenschermen: de sleutel die een scherm zelf maakt, en wat er op een scherm kan staan.
// Puur: ook bruikbaar in de browser (geen node:crypto).
import { z } from 'zod';

export const SCHERM_SLEUTEL_VORM = /^sch_[a-z2-7]{32}$/;
const BASE32 = 'abcdefghijklmnopqrstuvwxyz234567';

export function isSchermSleutel(t: unknown): t is string {
    return typeof t === 'string' && SCHERM_SLEUTEL_VORM.test(t);
}

/** rnd(n) geeft n willekeurige bytes (crypto.getRandomValues in de browser). */
export function nieuweSchermSleutel(rnd: (n: number) => Uint8Array): string {
    const b = rnd(32);
    let s = 'sch_';
    for (let i = 0; i < 32; i++) s += BASE32[b[i] & 31];
    return s;
}

export function schermKanaal(kanaal: string): string {
    return `scherm-${kanaal}`;
}

export const StandSchema = z.discriminatedUnion('weergave', [
    z.object({ weergave: z.literal('vandaag'), verwijzing: z.object({}).default({}) }),
    z.object({ weergave: z.literal('werklijst'), verwijzing: z.object({}).default({}) }),
    z.object({ weergave: z.literal('recept'), verwijzing: z.object({ id: z.string().min(1).max(60), bron: z.enum(['recept', 'gerecht', 'component']) }) }),
]);
export type Stand = z.infer<typeof StandSchema>;
