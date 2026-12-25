/**
 * Versiebewaker (SYNC-04): bij een nieuwe bronversie worden alleen de
 * voorstellen en akkoorden ongeldig die op de oude versie leunen.
 */
export interface Afhankelijkheid {
    /** Bijvoorbeeld "inkoopprijs:schoonoorder-blond-33cl" of "variant:schoonoorder-blond-33cl". */
    objectId: string;
    versie: number;
}

export interface Beoordeling {
    id: string;
    leuntOp: Afhankelijkheid[];
    verouderd?: boolean;
}

/** Geeft de ids terug die verouderd raken door de nieuwe versie van één object. */
export function geraakt(beoordelingen: Beoordeling[], nieuw: Afhankelijkheid): string[] {
    return beoordelingen
        .filter((b) => !b.verouderd && b.leuntOp.some((a) => a.objectId === nieuw.objectId && a.versie < nieuw.versie))
        .map((b) => b.id);
}
