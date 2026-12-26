/**
 * Adressen binnen het webshopscherm: één bestelling, of alle bestellingen
 * waarvan de prijs nog volgt. In de hash, net als de tabbladen daar. Puur.
 */
const WEBSHOP = '/verkoop/webshop';

/** Alle winkelbestellingen, per dag in hun vakje. Niet /verkoop/bestellingen: dat zijn de gourmetboxen. */
export const BESTELLINGEN_HREF = WEBSHOP;
export const bestellingHref = (nummer: string) => `${WEBSHOP}#order=${encodeURIComponent(nummer)}`;
export const PRIJS_HREF = `${WEBSHOP}#prijs`;

export function leesWebshopHash(hash: string): { order: string | null; prijs: boolean } {
    const h = hash.replace(/^#/, '');
    let order: string | null = null;
    if (h.startsWith('order=')) {
        try { order = decodeURIComponent(h.slice(6)) || null; } catch { /* een kapot adres opent niets */ }
    }
    return { order, prijs: h === 'prijs' };
}

interface Rij { status: string; rest_betaald_at?: string | null; winkel_order_regels: { klaar_op: string; prijs_volgt?: boolean | null }[] }

/** Bestellingen met een regel zonder prijs, nog niet afgerekend in de kassa (daarna ligt de prijs vast): wat nog opgehaald wordt eerst, daarna de laatste die geweest zijn. */
export function zonderPrijs<T extends Rij>(orders: readonly T[], vandaag: string): T[] {
    const dag = (o: T) => o.winkel_order_regels.map((r) => r.klaar_op).sort()[0] ?? '';
    return orders
        .filter((o) => o.status === 'betaald' && !o.rest_betaald_at && o.winkel_order_regels.some((r) => r.prijs_volgt))
        .sort((a, b) => {
            const [x, y] = [dag(a), dag(b)];
            if ((x < vandaag) !== (y < vandaag)) return x < vandaag ? 1 : -1;
            return x < vandaag ? y.localeCompare(x) : x.localeCompare(y);
        });
}
