import { formatEur } from '@/lib/format';

/* Vaste spatie: "€" en het bedrag breken nooit over twee regels. */
export const bedrag = (cents: number) => formatEur(cents / 100).replace(/ /g, '\u00a0');
export const perTekst = (eenheid: string, per: number) => (eenheid === 'gram' ? (per === 1000 ? 'per kilo' : `per ${per} gram`) : per === 1 ? 'per stuk' : `per ${per} stuks`);
export const dag = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', year: d.slice(0, 4) === String(new Date().getFullYear()) ? undefined : 'numeric' });
export const maandnaam = (m: string) => new Date(`${m}-15T12:00:00Z`).toLocaleDateString('nl-NL', { month: 'short' }).replace('.', '');
export const pct = (deel: number) => `${Math.round(deel * 100)}%`;
