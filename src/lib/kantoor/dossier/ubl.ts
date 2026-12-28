/**
 * LEES-02 voor e-facturen (UBL): gewone software, geen AI, kost niets.
 *
 * Streng: wat er niet staat of niet precies te lezen is blijft leeg en wordt gemeld, nooit nul of "stuks".
 * De oudere lezer in lib/ublIngress.ts vult wel aan en kent het btw-tarief van Exact (UBL 2.0) niet; die is van het bonnenkistje.
 * Of de factuur sluit, zegt alleen `natel`. Een barcode uit de factuur wordt nooit gebruikt (huisregel).
 */
import { XMLParser } from 'fast-xml-parser';
import { inhoudUitRegel, zoekOpdrachten, type Factuurregel, type Lezing } from './lees';
import { isBijkomend } from './regel';

type Knoop = Record<string, unknown>;
const lijst = (v: unknown): Knoop[] => (v === undefined || v === null ? [] : Array.isArray(v) ? v : [v]) as Knoop[];
const kind = (v: unknown, ...pad: string[]): unknown => pad.reduce<unknown>((k, p) => { const x = Array.isArray(k) ? k[0] : k; return x && typeof x === 'object' ? (x as Knoop)[p] : undefined; }, v);
function tekst(v: unknown): string | null {
    const x = Array.isArray(v) ? v[0] : v;
    const t = x && typeof x === 'object' ? (x as Knoop)['#text'] : x;
    return typeof t === 'string' && t.trim() ? t.trim() : null;
}
/** Alleen een echt getal met een punt. "1.234,50" of tekst is geen getal. */
function getal(v: unknown): number | null {
    const t = tekst(v);
    return t !== null && /^-?\d+(?:\.\d+)?$/.test(t) ? Number(t) : null;
}
/** Hele centen. Staat er een deel van een cent, dan is het geen bedrag dat je kunt narekenen. */
function centen(v: unknown): number | null {
    const n = getal(v);
    if (n === null) return null;
    const c = Math.round(n * 100);
    return Math.abs(n * 100 - c) < 1e-6 ? c : null;
}
/** Een prijs per stuk mag wel een deel van een cent hebben: 1,2345. */
const prijsCenten = (v: unknown, per: number | null): number | null => { const n = getal(v); return n === null || per === 0 ? null : Number(((n * 100) / (per ?? 1)).toFixed(6)); };

/** Codes die maar één ding kunnen betekenen. C62 en geen code zeggen niet of het een fles of een doos is. */
const EENHEID: Record<string, string> = { EA: 'stuks', H87: 'stuks', PCE: 'stuks', BO: 'fles', CT: 'doos', BX: 'doos', CS: 'krat', CR: 'krat', KGM: 'kg', LTR: 'liter' };

/** Het tarief staat bij het artikel (Peppol) of in het btw-blok van de regel (Exact, UBL 2.0). */
function tarief(r: Knoop): number | null {
    const sub = kind(r, 'TaxTotal', 'TaxSubtotal');
    return getal(kind(r, 'Item', 'ClassifiedTaxCategory', 'Percent')) ?? getal(kind(sub, 'Percent')) ?? getal(kind(sub, 'TaxCategory', 'Percent')) ?? getal(kind(r, 'TaxCategory', 'Percent'));
}
const isToeslag = (a: Knoop) => tekst(a.ChargeIndicator) === 'true';

/** De tekst uit het bestand, in de tekenset die het bestand zelf noemt. */
export function xmlTekst(bytes: Buffer): string {
    const naam = bytes.subarray(0, 200).toString('latin1').match(/encoding=["']([\w-]+)["']/i)?.[1] ?? 'utf-8';
    try { return new TextDecoder(naam).decode(bytes); } catch { return new TextDecoder('utf-8').decode(bytes); }
}

export function leesUbl(xml: string): { lezing: Lezing } | { reden: string } {
    if (/<!DOCTYPE/i.test(xml)) return { reden: 'deze e-factuur is anders opgebouwd dan mag' };
    let wortel: Knoop;
    try {
        wortel = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@_', removeNSPrefix: true, parseTagValue: false, trimValues: true }).parse(xml, true) as Knoop;
    } catch { return { reden: 'de e-factuur is kapot' }; }
    const f = (wortel.Invoice ?? wortel.CreditNote) as Knoop | undefined;
    if (!f || typeof f !== 'object') return { reden: 'dit xml-bestand is geen factuur' };

    const credit = Boolean(wortel.CreditNote) || tekst(f.InvoiceTypeCode) === '381';
    const partij = kind(f, 'AccountingSupplierParty', 'Party') as Knoop | undefined;
    const ids = lijst(partij?.PartyIdentification).map((p) => p.ID).filter((x): x is Knoop => typeof x === 'object' && x !== null);
    const kvkUit = (v: unknown) => tekst(v)?.replace(/\s/g, '').match(/^\d{8}$/)?.[0] ?? null;
    const totaal = f.LegalMonetaryTotal;
    const excl = centen(kind(totaal, 'TaxExclusiveAmount'));
    const incl = centen(kind(totaal, 'TaxInclusiveAmount'));
    /* Een creditnota staat in UBL meestal in de plus. Het kantoor rekent credit in de min. */
    const min = credit && (excl ?? incl ?? 0) > 0 ? -1 : 1;
    const maal = (n: number | null) => (n === null ? null : n === 0 ? 0 : n * min);

    const regels: Factuurregel[] = lijst(f.InvoiceLine ?? f.CreditNoteLine).map((r, i) => {
        const omschrijving = tekst(kind(r, 'Item', 'Name')) ?? tekst(kind(r, 'Item', 'Description')) ?? '';
        const q = (r.InvoicedQuantity ?? r.CreditedQuantity) as unknown;
        const code = q && typeof q === 'object' ? String((q as Knoop)['@_unitCode'] ?? '').toUpperCase() : '';
        const af = lijst(r.AllowanceCharge).map((a) => { const c = centen(a.Amount); return c === null ? NaN : isToeslag(a) ? -c : c; }).reduce((s, x) => s + x, 0);
        return {
            nr: i + 1, soort: 'artikel', omschrijving, leverancierscode: tekst(kind(r, 'Item', 'SellersItemIdentification', 'ID')),
            aantal: maal(getal(q)), eenheid: EENHEID[code] ?? null, inhoud: inhoudUitRegel(omschrijving),
            /* Een toeslag op de regel kent het narekenen niet: dan is de prijs onbekend in plaats van fout. */
            prijsCents: af >= 0 ? prijsCenten(kind(r, 'Price', 'PriceAmount'), getal(kind(r, 'Price', 'BaseQuantity'))) : null,
            kortingCents: af > 0 ? af : null, kortingPct: null,
            regeltotaalCents: maal(centen(r.LineExtensionAmount)), btwPct: tarief(r), vindplaats: null, bijkomend: isBijkomend(omschrijving),
        };
    });
    /* Vracht of korting over de hele factuur staat los van de regels, maar telt wel mee in het totaal. */
    for (const a of lijst(f.AllowanceCharge)) {
        const c = centen(a.Amount);
        const naam = tekst(a.AllowanceChargeReason) ?? (isToeslag(a) ? 'Kosten' : 'Korting');
        regels.push({ nr: regels.length + 1, soort: isToeslag(a) ? 'kosten' : 'korting', omschrijving: naam, leverancierscode: null, aantal: null, eenheid: null, inhoud: null, prijsCents: null,
            regeltotaalCents: maal(c === null ? null : isToeslag(a) ? c : -c), btwPct: getal(kind(a, 'TaxCategory', 'Percent')), vindplaats: null, bijkomend: true });
    }

    const subs = lijst(f.TaxTotal).flatMap((t) => lijst(t.TaxSubtotal));
    const btw = subs.map((s) => ({ pct: getal(s.Percent) ?? getal(kind(s, 'TaxCategory', 'Percent')), cents: maal(centen(s.TaxAmount)), basis: maal(centen(s.TaxableAmount)) }));
    const goed = btw.filter((b): b is { pct: number; cents: number; basis: number | null } => b.pct !== null && b.cents !== null);
    const kop: Lezing['kop'] = {
        factuurnummer: tekst(f.ID), datum: tekst(f.IssueDate), valuta: tekst(f.DocumentCurrencyCode),
        leverancierNaam: tekst(kind(partij, 'PartyName', 'Name')) ?? tekst(kind(partij, 'PartyLegalEntity', 'RegistrationName')),
        btwNummer: tekst(kind(partij, 'PartyTaxScheme', 'CompanyID')),
        kvk: kvkUit(kind(partij, 'PartyLegalEntity', 'CompanyID')) ?? ids.filter((x) => /kvk|0106/i.test(`${x['@_schemeAgencyName'] ?? ''} ${x['@_schemeID'] ?? ''}`)).map(kvkUit).find(Boolean) ?? null,
        iban: lijst(f.PaymentMeans).map((p) => tekst(kind(p, 'PayeeFinancialAccount', 'ID'))).find((x) => x && /^[A-Z]{2}\d{2}[A-Z0-9 ]{8,}$/i.test(x)) ?? null,
        orderref: tekst(kind(f, 'OrderReference', 'ID')),
        totaalExclCents: maal(excl), totaalInclCents: maal(incl), btwCents: goed.map((b) => ({ pct: b.pct, cents: b.cents, ...(b.basis === null ? {} : { basis: b.basis }) })),
    };
    const nietGevonden = [
        ...(['factuurnummer', 'datum', 'totaalExclCents', 'totaalInclCents'] as const).filter((k) => kop[k] === null).map((k) => `kop.${k}`),
        ...regels.flatMap((r) => (['aantal', 'prijsCents', 'regeltotaalCents', 'btwPct'] as const).filter((k) => r[k] === null && !(r.bijkomend && k !== 'regeltotaalCents' && k !== 'btwPct')).map((k) => `regel${r.nr}.${k}`)),
    ];
    const vrijeTekst = [...lijst(f.Note).map(tekst), tekst(f.Note), ...regels.map((r) => r.omschrijving)].filter(Boolean).join('\n');
    return { lezing: { herkomst: 'ubl', kop, regels, credit, nietGevonden, verdacht: zoekOpdrachten(vrijeTekst), ...(goed.length < btw.length ? { btwOnbewezen: true } : {}) } };
}
