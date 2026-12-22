/**
 * Artikelmatcher (software): welke factuurregel is welk product?
 * Eerst op leverancierscode, dan op naam. Nooit op barcode: die koppelt
 * Mathijs zelf bij het uitpakken. Bij twijfel: nieuw (leeg paspoort).
 */

import { zoekProduct } from '../drankketen';

export interface MatchProduct {
    id: string;
    naam: string;
    type: string;
    leverancier_id: number | null;
    leverancier_code: string | null;
}

export interface Match {
    soort: 'code' | 'naam' | 'nieuw';
    product: MatchProduct | null;
    reden: string;
}

/**
 * Een artikelcode vooraan de factuurregel: "017411 In The Steep", "Art. 12345 - Blond",
 * "[A-1022] Kessemus". Alleen als het echt een code is (cijfers, of letters met cijfers).
 */
export function leesCode(regelnaam: string): string | null {
    const t = regelnaam.trim();
    const m = /^(?:art(?:ikel)?\.?\s*(?:nr\.?)?\s*:?\s*)?\[?([A-Z]{0,4}-?\d{3,10})\]?\s*[-–:]?\s+\S/i.exec(t);
    return m ? m[1].toUpperCase() : null;
}

const norm = (c: string) => c.trim().toUpperCase().replace(/^0+(?=\d)/, '');

export function matchArtikel(
    regel: { naam: string; code: string | null },
    producten: MatchProduct[],
    leverancierId: number | null,
): Match {
    if (regel.code) {
        const c = norm(regel.code);
        const opCode = producten.filter((p) =>
            p.leverancier_code && norm(p.leverancier_code) === c
            && (leverancierId === null || p.leverancier_id === null || p.leverancier_id === leverancierId));
        if (opCode.length === 1) return { soort: 'code', product: opCode[0], reden: `leverancierscode ${regel.code}` };
        if (opCode.length > 1) return { soort: 'nieuw', product: null, reden: `code ${regel.code} staat bij meer producten; jij kiest` };
    }
    const opNaam = zoekProduct(regel.naam, producten);
    if (opNaam) return { soort: 'naam', product: producten.find((p) => p.id === opNaam.id) ?? null, reden: `naam lijkt op ${opNaam.naam}` };
    return { soort: 'nieuw', product: null, reden: 'nieuw product' };
}
