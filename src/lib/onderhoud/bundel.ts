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

/** Wat er sinds de melding goed ging: per taak de laatste gelukte keer, en de laatste controle van de koppelingen. */
export interface Herstel {
    gelukt: ReadonlyMap<string, string>;
    koppelingen: readonly { naam: string; wie?: string | null; kleur: string }[];
    koppelingenOp: string | null;
}

/** Is deze storing voorbij? Alleen als dezelfde taak ná de melding goed liep, of dezelfde koppeling daarna groen was. */
export function hersteld(m: Bundelbaar, h: Herstel): boolean {
    const sinds = Date.parse(m.created_at);
    if (m.soort === 'fout') {
        const goed = h.gelukt.get(m.taak.split('?')[0]);
        return goed !== undefined && Date.parse(goed) > sinds;
    }
    if (m.soort !== 'koppeling' || !h.koppelingenOp || Date.parse(h.koppelingenOp) <= sinds) return false;
    return h.koppelingen.some((k) => k.kleur === 'groen' && stam(m) === `koppeling:${k.naam}:${k.wie ?? ''}`);
}
