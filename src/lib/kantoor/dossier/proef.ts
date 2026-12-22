/**
 * Proef 1 (masterplan H7): de verzonnen testfactuur F-TEST-001 van
 * "Brouwerij Test" voor Schoonoorder Blond. 2 dozen van 24 flessen à € 2,60,
 * samen € 124,80 ex btw. Alleen testgegevens; niets hiervan bestaat echt.
 */
import type { RuweLezing } from './lees';

export const ORG_TEST = '00000000-0000-0000-0000-00000000000a';
export const LEVERANCIER_TEST = { id: '901', naam: 'Brouwerij Test', btw: 'NL000000000B01', kvk: '00000001', iban: null };

/** De tekst zoals een pdf-bibliotheek hem uit de testfactuur haalt (pagina 1). */
export const F_TEST_001_PDF_TEKST = [
    'Brouwerij Test',
    'Btw-nummer NL000000000B01 · KvK 00000001',
    'Factuur F-TEST-001',
    'Factuurdatum 2026-12-21',
    'Valuta EUR',
    'Uw referentie PO-TEST-001',
    'Art. 4711 Schoonoorder Blond 33cl, doos 24 stuks | 2 | doos | 2,60 | 124,80 | 21%',
    'Totaal excl. btw 124,80',
    'Btw 21% 26,21',
    'Totaal incl. btw 151,01',
].join('\n');

/** Wat een AI-lezer (LEES-05) zou teruggeven, met per veld het letterlijke stukje bron. */
export const F_TEST_001_AI: RuweLezing = {
    kop: {
        factuurnummer: { waarde: 'F-TEST-001', bron: 'Factuur F-TEST-001' },
        datum: { waarde: '2026-12-21', bron: 'Factuurdatum 2026-12-21' },
        valuta: { waarde: 'EUR', bron: 'Valuta EUR' },
        leverancierNaam: { waarde: 'Brouwerij Test', bron: 'Brouwerij Test' },
        btwNummer: { waarde: 'NL000000000B01', bron: 'Btw-nummer NL000000000B01' },
        kvk: { waarde: '00000001', bron: 'KvK 00000001' },
        orderref: { waarde: 'PO-TEST-001', bron: 'Uw referentie PO-TEST-001' },
        totaalExclCents: { waarde: 12480, bron: 'Totaal excl. btw 124,80' },
        btwCents: { waarde: [{ pct: 21, cents: 2621 }], bron: 'Btw 21% 26,21' },
        totaalInclCents: { waarde: 15101, bron: 'Totaal incl. btw 151,01' },
    },
    regels: [{
        vindplaats: { pagina: 1, regel: 7 },
        regeltekst: 'Art. 4711 Schoonoorder Blond 33cl, doos 24 stuks | 2 | doos | 2,60 | 124,80 | 21%',
        velden: {
            omschrijving: { waarde: 'Schoonoorder Blond 33cl, doos 24 stuks', bron: 'Schoonoorder Blond 33cl, doos 24 stuks' },
            leverancierscode: { waarde: '4711', bron: 'Art. 4711' },
            aantal: { waarde: 2, bron: '| 2 |' },
            eenheid: { waarde: 'doos', bron: '| doos |' },
            inhoud: { waarde: 24, bron: 'doos 24 stuks' },
            prijsCents: { waarde: 260, bron: '2,60' },
            regeltotaalCents: { waarde: 12480, bron: '124,80' },
            btwPct: { waarde: 21, bron: '21%' },
        },
    }],
};

/** Dezelfde factuur als UBL (e-factuur). Wordt gelezen door de bestaande parser (software, gratis). */
export const F_TEST_001_UBL = `<?xml version="1.0" encoding="UTF-8"?>
<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"
  xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2"
  xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
  <cbc:ID>F-TEST-001</cbc:ID>
  <cbc:IssueDate>2026-12-21</cbc:IssueDate>
  <cbc:DocumentCurrencyCode>EUR</cbc:DocumentCurrencyCode>
  <cac:OrderReference><cbc:ID>PO-TEST-001</cbc:ID></cac:OrderReference>
  <cac:AccountingSupplierParty><cac:Party>
    <cac:PartyName><cbc:Name>Brouwerij Test</cbc:Name></cac:PartyName>
    <cac:PartyTaxScheme><cbc:CompanyID>NL000000000B01</cbc:CompanyID><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:PartyTaxScheme>
    <cac:PartyLegalEntity><cbc:CompanyID>00000001</cbc:CompanyID></cac:PartyLegalEntity>
  </cac:Party></cac:AccountingSupplierParty>
  <cac:TaxTotal>
    <cbc:TaxAmount currencyID="EUR">26.21</cbc:TaxAmount>
    <cac:TaxSubtotal><cbc:TaxableAmount currencyID="EUR">124.80</cbc:TaxableAmount><cbc:TaxAmount currencyID="EUR">26.21</cbc:TaxAmount>
      <cac:TaxCategory><cbc:ID>S</cbc:ID><cbc:Percent>21</cbc:Percent><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:TaxCategory></cac:TaxSubtotal>
  </cac:TaxTotal>
  <cac:LegalMonetaryTotal>
    <cbc:LineExtensionAmount currencyID="EUR">124.80</cbc:LineExtensionAmount>
    <cbc:TaxExclusiveAmount currencyID="EUR">124.80</cbc:TaxExclusiveAmount>
    <cbc:TaxInclusiveAmount currencyID="EUR">151.01</cbc:TaxInclusiveAmount>
    <cbc:PayableAmount currencyID="EUR">151.01</cbc:PayableAmount>
  </cac:LegalMonetaryTotal>
  <cac:InvoiceLine>
    <cbc:ID>1</cbc:ID>
    <cbc:InvoicedQuantity unitCode="CT">2</cbc:InvoicedQuantity>
    <cbc:LineExtensionAmount currencyID="EUR">124.80</cbc:LineExtensionAmount>
    <cac:Item><cbc:Name>Schoonoorder Blond 33cl, doos 24 stuks</cbc:Name>
      <cac:SellersItemIdentification><cbc:ID>4711</cbc:ID></cac:SellersItemIdentification>
      <cac:StandardItemIdentification><cbc:ID schemeID="0160">8719999999999</cbc:ID></cac:StandardItemIdentification>
      <cac:ClassifiedTaxCategory><cbc:ID>S</cbc:ID><cbc:Percent>21</cbc:Percent><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:ClassifiedTaxCategory>
    </cac:Item>
    <cac:Price><cbc:PriceAmount currencyID="EUR">62.40</cbc:PriceAmount></cac:Price>
  </cac:InvoiceLine>
</Invoice>`;
