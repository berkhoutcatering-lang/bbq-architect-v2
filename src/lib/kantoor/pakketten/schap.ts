import { winkelwaardeCenten } from '@/lib/winkel/rekenen';
import { getal, type Pakket, type Product as PakketProduct } from './pakket';

type Product = PakketProduct & { prijsPer?: number | null; winkelCent?: number | null };
const positief = (n: number | null | undefined): n is number => n != null && Number.isSafeInteger(n) && n > 0;

/** Losse winkelwaarde van één pakket, per regel in centen afgerond. Nooit een deelsom. */
export function schap(p: Pakket, producten: Product[]): number | null {
    if (!p.regels.length || p.regels.length > 20) return null;
    const perId = new Map(producten.map(product => [product.id, product]));
    if (perId.size !== producten.length) return null;
    let totaal = 0;
    for (const regel of p.regels) {
        const product = perId.get(regel.id);
        const per = typeof regel.per === 'string' ? getal(regel.per) : NaN;
        if (!product || !regel.id.trim() || regel.id.length > 60 || product.eenheid !== regel.eenheid ||
            (regel.eenheid !== 'gram' && regel.eenheid !== 'stuk') ||
            !positief(per) || !positief(product.prijsPer) || !positief(product.winkelCent) ||
            !Number.isSafeInteger(product.winkelCent * per)) return null;
        perId.delete(regel.id); // Een dubbel onderdeel maakt de som onbetrouwbaar.
        const cent = winkelwaardeCenten({
            prijs_per: product.prijsPer, winkelprijs_incl_cents: product.winkelCent,
        }, per);
        if (!positief(cent) || totaal + cent > 999999) return null;
        totaal += cent;
    }
    return totaal;
}
