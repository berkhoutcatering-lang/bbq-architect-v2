/**
 * Dezelfde storing is één melding, ook als hij elke ochtend terugkomt.
 *
 * De ochtendronde schrijft per dag een regel per rode koppeling of fout (zo blijft te zien hoe lang
 * iets al stuk is). Op het scherm hoort daar één kaart bij: de nieuwste, met sinds wanneer en hoe vaak.
 */
export interface Bundelbaar { id: string; soort: string; sleutel: string; taak: string; created_at: string }
export type Gebundeld<T> = T & { sinds: string; keer: number };

/** Welke meldingen bij elkaar horen. Koppelingen ook per account (zit in de sleutel); kosten en de noodrem blijven per dag los. */
export function stam(m: Pick<Bundelbaar, 'soort' | 'sleutel' | 'taak'>): string {
    if (m.soort === 'koppeling') return m.sleutel.replace(/:\d{4}-\d{2}-\d{2}$/, '');
    if (m.soort === 'fout') return `fout:${m.taak}`;
    return m.sleutel;
}

/** Nieuwste eerst erin, nieuwste per storing eruit. */
export function bundel<T extends Bundelbaar>(rijen: T[]): Gebundeld<T>[] {
    const uit = new Map<string, Gebundeld<T>>();
    for (const r of [...rijen].sort((a, b) => b.created_at.localeCompare(a.created_at))) {
        const k = stam(r);
        const eerste = uit.get(k);
        if (!eerste) uit.set(k, { ...r, sinds: r.created_at, keer: 1 });
        else { eerste.sinds = r.created_at; eerste.keer += 1; }
    }
    return [...uit.values()];
}
