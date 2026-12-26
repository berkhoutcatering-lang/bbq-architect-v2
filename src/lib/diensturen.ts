/** Uren van een dienst, zonder dat één vergeten klok een heel jaar aan loonkosten verzint. */
export interface Dienst { start_time?: string | null; end_time?: string | null; status?: string | null }

const ETMAAL = 24;
const uren = (van: number, tot: number) => (tot - van) / 3_600_000;

/** Langer dan een etmaal werkt niemand: dan is er vergeten uit te klokken en weten we de uren niet. */
export function dienstUren(d: Dienst): number {
    if (!d.start_time || !d.end_time) return 0;
    const u = uren(Date.parse(d.start_time), Date.parse(d.end_time));
    return u > 0 && u <= ETMAAL ? u : 0;
}

/** Diensten van meer dan een etmaal, ook als de klok nog loopt. */
export function vergetenKlokken<T extends Dienst>(diensten: readonly T[], nu = new Date()): T[] {
    return diensten.filter((d) => {
        if (!d.start_time || (!d.end_time && d.status !== 'active')) return false;
        return uren(Date.parse(d.start_time), d.end_time ? Date.parse(d.end_time) : nu.getTime()) > ETMAAL;
    });
}
