/**
 * Barcodekoppelaar (software): wat betekent een scan bij het uitpakken?
 *
 *  - gevonden:      de barcode hoort bij een regel van deze levering;
 *  - koppel:        onbekende barcode, er zijn regels zonder barcode: Mathijs tikt aan welke;
 *  - niet_op_lijst: de barcode hoort bij een product dat niet in deze levering zit;
 *  - dubbel:        de barcode staat al op twee regels (of een andere regel heeft hem);
 *  - onbekend:      geen geldige code, of niets om aan te koppelen.
 *
 * Niets wordt hier opgeslagen. Barcodes komen alleen uit zijn scan.
 */

export interface ScanRegel {
    id: string;
    naam: string;
    productId: string | null;
    /** De barcode die het product al heeft. */
    productEan: string | null;
    /** De barcode die bij dit uitpakken gescand is. */
    ean: string | null;
}

export interface BekendProduct { id: string; naam: string; ean: string | null }

export type ScanUitslag =
    | { soort: 'gevonden'; regelId: string; naam: string }
    | { soort: 'koppel'; code: string; kandidaten: { id: string; naam: string }[] }
    | { soort: 'niet_op_lijst'; melding: string }
    | { soort: 'dubbel'; melding: string }
    | { soort: 'onbekend'; melding: string };

export function schoonCode(ruw: string): string | null {
    const c = ruw.replace(/\s+/g, '');
    return /^\d{8,14}$/.test(c) ? c : null;
}

export function verwerkScan(ruw: string, regels: ScanRegel[], producten: BekendProduct[]): ScanUitslag {
    const code = schoonCode(ruw);
    if (!code) return { soort: 'onbekend', melding: `"${ruw}" is geen geldige barcode.` };

    const opRegel = regels.filter((r) => r.productEan === code || r.ean === code);
    if (opRegel.length > 1) return { soort: 'dubbel', melding: `Barcode ${code} staat op meer regels: ${opRegel.map((r) => r.naam).join(', ')}.` };
    if (opRegel.length === 1) return { soort: 'gevonden', regelId: opRegel[0].id, naam: opRegel[0].naam };

    const elders = producten.find((p) => p.ean === code && !regels.some((r) => r.productId === p.id));
    if (elders) return { soort: 'niet_op_lijst', melding: `Barcode ${code} hoort bij ${elders.naam}, en dat zit niet in deze levering.` };

    const kandidaten = regels.filter((r) => !r.productEan && !r.ean).map((r) => ({ id: r.id, naam: r.naam }));
    if (!kandidaten.length) return { soort: 'onbekend', melding: `Onbekende barcode ${code}: alle producten van deze levering hebben al een barcode.` };
    return { soort: 'koppel', code, kandidaten };
}

/** Controle vlak voor het koppelen aan één regel (de lijst kan intussen veranderd zijn). */
export function magKoppelen(ruw: string, regelId: string, regels: ScanRegel[], producten: BekendProduct[]): { ok: true; code: string } | { ok: false; melding: string } {
    const code = schoonCode(ruw);
    if (!code) return { ok: false, melding: `"${ruw}" is geen geldige barcode.` };
    const regel = regels.find((r) => r.id === regelId);
    if (!regel) return { ok: false, melding: 'Deze regel bestaat niet (meer).' };
    if (regel.productEan) return { ok: false, melding: `${regel.naam} heeft al barcode ${regel.productEan}.` };
    if (regel.ean && regel.ean !== code) return { ok: false, melding: `${regel.naam} is al gekoppeld aan ${regel.ean}.` };
    const andereRegel = regels.find((r) => r.id !== regelId && (r.ean === code || r.productEan === code));
    if (andereRegel) return { ok: false, melding: `Barcode ${code} staat al bij ${andereRegel.naam}.` };
    const anderProduct = producten.find((p) => p.ean === code && p.id !== regel.productId);
    if (anderProduct) return { ok: false, melding: `Barcode ${code} hoort al bij ${anderProduct.naam}.` };
    return { ok: true, code };
}
