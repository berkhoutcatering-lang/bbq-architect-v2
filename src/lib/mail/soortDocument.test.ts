import { describe, expect, it } from 'vitest';
import { soortDocument } from './soortDocument';

const s = (tekst: string | null, naam = 'bestand.pdf', onderwerp = '') => soortDocument({ tekst, naam, onderwerp });

describe('soortDocument', () => {
    it('een gewone factuur, ook als er verderop een herinnering of de voorwaarden genoemd worden', () => {
        expect(s('Testslager\nFactuurnummer: 123\nGehakt 10,00\nNa een herinnering rekenen wij kosten.\nOp al onze leveringen zijn de algemene voorwaarden van toepassing')).toBe('factuur');
        expect(s('Invoice\nInvoice number 1')).toBe('factuur');
        expect(s('Receipt from Test Inc.')).toBe('factuur');
    });
    it('een regel over de pakbon of de voorwaarden maakt van een factuur geen pakbon', () => {
        expect(s('Test BV\nFactuur F/1\nBetaalvoorwaarden: 15 dagen\nAlgemene voorwaarden: test.test')).toBe('factuur');
        expect(s('Factuuradres\nFactuurnummer 1\nPakbon: 12')).toBe('factuur');
    });
    it('een herinnering is geen factuur, ook met de factuur erachter geplakt', () => {
        expect(s('Test BV\nHERINNERING\nFactuurnummer 1')).toBe('herinnering');
        expect(s('Betreft: Betalingsherinnering 21 december\nFact.nummer 1')).toBe('herinnering');
        expect(s('Beste klant\nfactuurnr. 1', 'Test_Herinnering 1.pdf')).toBe('herinnering');
    });
    it('een bestelling, pakbon, offerte of voorwaarden ook niet', () => {
        expect(s('Orderbevestiging Laatste update\nmeer op test.nl/factuur')).toBe('bestelling');
        expect(s('Factuuradres', 'Orderbevestiging_order_1.pdf')).toBe('bestelling');
        expect(s('PAKBON 12\nfactuuradres')).toBe('pakbon');
        expect(s('Offerte 12')).toBe('offerte');
        expect(s('De factuur moet binnen 14 dagen betaald zijn', 'algemene-voorwaarden.pdf')).toBe('voorwaarden');
    });
    it('zegt de pdf zelf niets, dan telt het onderwerp; een factuur bij een herinneringsmail blijft een factuur', () => {
        expect(s('1562 263529', 'scan.pdf', 'Uw factuur van Testvlees')).toBe('factuur');
        expect(s(null, 'scan.pdf', 'Factuur 12')).toBe('factuur');
        expect(s('Factuurnummer: 12', 'scan.pdf', 'Herinnering')).toBe('factuur');
    });
    it('weten we het niet, dan zeggen we dat', () => {
        expect(s('Recept voor soep')).toBe('onbekend');
        expect(s(null, 'scan.pdf', 'Herinnering factuur 12')).toBe('onbekend');
        expect(s('het factuuradres is gewijzigd')).toBe('onbekend');
    });
});
