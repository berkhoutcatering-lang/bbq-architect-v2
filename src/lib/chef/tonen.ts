import type { Uitkomst } from './rekenen';
const nl = (n: number, d = 1) => n.toLocaleString('nl-NL', { maximumFractionDigits: d });
/** Onbekend is een streepje, nooit een nul. */
export const gram = (n: number | null | undefined) => (n === null || n === undefined ? '—' : `${nl(n, 1)} g`);
export const euro = (centen: number | null | undefined) => (centen === null || centen === undefined ? '—' : (centen / 100).toLocaleString('nl-NL', { style: 'currency', currency: 'EUR' }));
export const dagKort = (iso: string) => new Date(iso.length === 10 ? `${iso}T12:00:00` : iso).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Europe/Amsterdam' });
export function toon(u: Uitkomst): string {
    if (u.waarde === null) return '—';
    return u.eenheid === 'cent' ? euro(u.waarde) : u.eenheid === '%' ? `${nl(u.waarde)}%` : `${nl(u.waarde)} ${u.eenheid}`;
}
export const mist = (u: Uitkomst) => (u.waarde === null && u.ontbreekt.length ? `Nog nodig: ${u.ontbreekt.join(', ')}.` : null);
