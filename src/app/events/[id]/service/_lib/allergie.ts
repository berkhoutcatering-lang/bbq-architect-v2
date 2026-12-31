/** Hoe een allergie in beeld komt. Eén plek, zodat niets wegvalt: geen gast zonder tafel, geen allergeen achter een notitie. */
import { ALLERGENS, type AllergyEntry } from '../_types/service';

const ERNST: Record<string, number> = { critical: 0, high: 1 };

/** Alle allergenen in woorden, met de notitie erbij als die iets toevoegt. */
export function allergieWat(a: Pick<AllergyEntry, 'allergens' | 'note'>): string {
    const namen = a.allergens.map((c) => ALLERGENS[c]?.label ?? c);
    const notitie = a.note.trim();
    if (notitie && !namen.some((n) => n.toLowerCase() === notitie.toLowerCase())) namen.push(notitie);
    return namen.join(', ') || 'allergie, niet ingevuld welke';
}

/** Tafel 0 bestaat niet: dan is de tafel nog niet ingevuld. */
export const allergieWaar = (a: Pick<AllergyEntry, 'table'>): string => (a.table > 0 ? `Tafel ${a.table}` : 'Tafel onbekend');

/** Iedereen, de ernstigste eerst en daarna op tafel. */
export function allergieOpErnst(lijst: readonly AllergyEntry[]): AllergyEntry[] {
    return [...lijst].sort((a, b) => (ERNST[a.severity ?? ''] ?? 2) - (ERNST[b.severity ?? ''] ?? 2) || a.table - b.table);
}
