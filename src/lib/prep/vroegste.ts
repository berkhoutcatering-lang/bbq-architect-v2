/**
 * Twee keer tegelijk bewaard (twee tabbladen, telefoon en computer): dan staat hetzelfde werk er dubbel. Er is geen slot in de database, dus wie
 * bewaart kijkt daarna nog eens. Wat het eerst bewaard is blijft, de rest gaat weg, van wie het ook is. Omdat iedereen dezelfde regel volgt,
 * blijft er altijd precies één stel over: nooit twee, en nooit geen.
 */
export interface Bewaard<I extends string | number> { id: I; created_at: string }

/** De rijen die weg mogen: alles wat in zijn groep niet bij het eerste stel hoort. Rijen van één keer bewaren hebben hetzelfde tijdstip. */
export function teVeel<I extends string | number, R extends Bewaard<I>>(rijen: readonly R[], groep: (r: R) => string = () => ''): I[] {
    const eerste = new Map<string, string>();
    for (const r of rijen) { const g = groep(r), al = eerste.get(g); if (al === undefined || r.created_at < al) eerste.set(g, r.created_at); }
    return rijen.filter((r) => r.created_at !== eerste.get(groep(r))).map((r) => r.id);
}
