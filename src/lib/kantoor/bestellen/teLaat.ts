/** Bestellingen die er al hadden moeten zijn, maar waarvan nooit een ontvangst is geboekt. Puur. */

interface Regel { inventory_id: number | null; naam: string; qty_ordered: number; qty_received: number | null; unit: string }
export interface OudeBestelling { leverancier_naam: string; sent_at: string | null; window_end: string | null; lines: Regel[] }

/** `vandaag` = jjjj-mm-dd. */
export const isTeLaat = (windowEnd: string | null, vandaag: string) => windowEnd !== null && windowEnd < vandaag;

/**
 * Een oude bestelling blijft meetellen als onderweg, anders bestel je hetzelfde
 * nog eens. Maar staat er daardoor minder op de lijst, dan hoort hij dat te weten.
 * `doorOnderweg` = de ingrediënten waarvoor dat zo is. Null = niets te melden.
 */
export function oudeBestellingZin(orders: readonly OudeBestelling[], doorOnderweg: readonly number[], vandaag: string): string | null {
    const minder = new Set(doorOnderweg);
    const oud = orders.filter((o) => isTeLaat(o.window_end, vandaag)).flatMap((o) => {
        const open = o.lines.filter((l) => l.inventory_id !== null && minder.has(l.inventory_id) && l.qty_ordered > (l.qty_received ?? 0));
        return open.length ? [{ ...o, open }] : [];
    });
    if (!oud.length) return null;
    const dag = (iso: string | null) => (iso ? ` van ${new Date(iso).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', timeZone: 'Europe/Amsterdam' })}` : '');
    const wat = (l: Regel) => `${(l.qty_ordered - (l.qty_received ?? 0)).toLocaleString('nl-NL', { maximumFractionDigits: 2 })} ${l.unit} ${l.naam}`;
    const over = (n: number) => (n > 3 ? ` en nog ${n - 3}` : '');
    if (oud.length === 1) {
        const [o] = oud;
        return `Let op: er staat minder op deze lijst door je bestelling bij ${o.leverancier_naam}${dag(o.sent_at)} (${o.open.slice(0, 3).map(wat).join(', ')}${over(o.open.length)}). Die is nooit als ontvangen geboekt, dus de app rekent erop dat hij nog komt. Klopt dat niet, haal hem dan weg bij Onderweg.`;
    }
    return `Let op: er staat minder op deze lijst door ${oud.length} oude bestellingen (${oud.slice(0, 3).map((o) => `${o.leverancier_naam}${dag(o.sent_at)}`).join(', ')}${over(oud.length)}). Ze zijn nooit als ontvangen geboekt, dus de app rekent erop dat ze nog komen. Klopt dat niet, haal ze dan weg bij Onderweg.`;
}
