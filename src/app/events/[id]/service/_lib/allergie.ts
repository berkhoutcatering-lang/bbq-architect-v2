/** Hoe een allergie in beeld komt. Eén plek, zodat niets wegvalt: geen gast zonder tafel, geen allergeen achter een notitie. */
import { ALLERGENS, type AllergyEntry, type ServiceEvent } from '../_types/service';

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

export interface AllergieStand { toon: 'crit' | 'warn' | 'info'; kop: string; sub: string }

/**
 * Wat het bord over allergieën zegt. Een lege lijst is geen "geen allergieën": er is dan niets ingevuld,
 * en of er gevraagd is weet de app niet. De kop begint nooit met "geen": afgekapt op een smal scherm
 * stond er dan alsnog dat er geen zijn.
 */
export function allergieStand({ allergyTable: lijst, allergieGelezen }: Pick<ServiceEvent, 'allergyTable' | 'allergieGelezen'>): AllergieStand {
    const streng = [...new Set(lijst.filter((a) => a.severity === 'critical')
        .map((a) => `${a.table > 0 ? `T${a.table}` : 'Tafel onbekend:'} ${allergieWat(a).toLowerCase()}`))];
    if (streng.length) return { toon: 'crit', kop: streng.join(' · '), sub: 'streng, apart gereedschap' };
    if (allergieGelezen === false) return { toon: 'warn', kop: 'Allergieën niet gelezen', sub: 'vraag het na' };
    if (!lijst.length) return { toon: 'warn', kop: 'Allergieën niet ingevuld', sub: 'vraag het na' };
    return { toon: 'info', kop: lijst.length === 1 ? '1 gast met een allergie' : `${lijst.length} gasten met een allergie`, sub: 'staat in de lijst' };
}

/** Dezelfde lijst voor elke vraag aan Rook, zodat hij nooit zonder allergieën antwoordt. */
export function allergieVoorRook({ allergyTable, allergieGelezen }: Pick<ServiceEvent, 'allergyTable' | 'allergieGelezen'>) {
    return {
        allergieGelezen,
        allergies: allergyTable.map((a) => ({
            table: a.table, person: a.name, issue: a.note, allergens: a.allergens as string[],
            severity: a.severity === 'critical' || a.allergens.includes('N') || a.allergens.includes('VE') ? 'critical' : 'must',
        })),
    };
}
