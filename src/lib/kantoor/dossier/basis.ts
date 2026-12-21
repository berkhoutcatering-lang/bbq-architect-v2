/**
 * Onderdeel 3: wat alle blokken delen. Zuiver.
 *
 * Hier staan de instelbare keuzes voor de drie open besluiten (B12, B13, B14).
 * Mathijs verandert ze; de rest van de code leest ze alleen.
 */
import type { Wacht } from './prijs';

export type { Wacht };
export const isWacht = (x: unknown): x is Wacht => typeof x === 'object' && x !== null && 'wacht' in x;

export interface Persoon { naam: string; rol: 'mathijs' | 'medewerker'; /** Proeftelling gedaan (KENNIS-54). */ ingewerkt?: boolean }
export const MATHIJS: Persoon = { naam: 'Mathijs', rol: 'mathijs' };

export type Geldplek = 'lade' | 'kluis' | 'onderweg' | 'bank';
export interface Keuzes {
    /** B12: deze verplaatsingen mag een ingewerkte medewerker vastleggen. De rest alleen Mathijs. */
    medewerkerMagVerplaatsen: { van: Geldplek; naar: Geldplek }[];
    /** B13: mag een maand dicht met een open verschil, met een reden per verschil? */
    maandDichtMetVerschil: boolean;
    /** B14: de eigen rekeningen. Een tweede mag; dan herkent BANK-02 een interne overboeking. */
    eigenRekeningen: string[];
}
/** De veilige keuzes van 21-12-2026, tot Mathijs besluit. Rekeningnummers vult hij zelf in. */
export const VEILIGE_KEUZES: Keuzes = { medewerkerMagVerplaatsen: [{ van: 'lade', naar: 'kluis' }], maandDichtMetVerschil: true, eigenRekeningen: [] };

export const heelBedrag = (c: number | null | undefined): c is number => typeof c === 'number' && Number.isSafeInteger(c);
/** Rekent in hele centen. Iets anders is een fout in de invoer, geen afronding. */
export function eisCenten(c: number, wat: string): number {
    if (!heelBedrag(c)) throw new Error(`${wat} is geen heel aantal centen`);
    return c;
}
export const euro = (c: number) => `${c < 0 ? 'min ' : ''}€ ${(Math.abs(c) / 100).toFixed(2).replace('.', ',')}`;
export const som = (n: number[]) => n.reduce((s, x) => s + x, 0);
/** Hele dagen van a naar b (JJJJ-MM-DD). */
export const dagenTussen = (a: string, b: string) => Math.round((Date.parse(`${b.slice(0, 10)}T00:00:00Z`) - Date.parse(`${a.slice(0, 10)}T00:00:00Z`)) / 86_400_000);
export const plusDagen = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
/** Een bestaande kalenderdag, dus geen 2027-02-30. */
export const isDag = (d: string | null | undefined): d is string => !!d && /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && plusDagen(d, 0) === d;
export const rond3 = (n: number) => Math.round(n * 1000) / 1000;

/** Wat al gebeurd is, op sleutel: dezelfde invoer geeft het eerdere resultaat terug (V-C, V-G). */
export class Eenmalig<T> {
    private m = new Map<string, T>();
    doe(sleutel: string, maak: () => T): { nieuw: boolean; uit: T } {
        const er = this.m.get(sleutel);
        if (er !== undefined) return { nieuw: false, uit: er };
        const uit = maak();
        this.m.set(sleutel, uit);
        return { nieuw: true, uit };
    }
    get alles(): T[] { return [...this.m.values()]; }
}

/** Eén melding per gebeurtenis: gaat het weer goed, dan mag hij later opnieuw. */
export class Meldgeheugen {
    private open = new Set<string>();
    /** Geeft alleen de sleutels die nu nieuw zijn en vergeet wat voorbij is. */
    bekijk(nu: string[]): string[] {
        const nieuw = [...new Set(nu)].filter((s) => !this.open.has(s));
        this.open = new Set(nu);
        return nieuw;
    }
}
