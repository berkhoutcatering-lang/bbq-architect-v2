import { describe, expect, it } from 'vitest';
import { isDuidelijkFactuur, soortDocument } from './soortDocument';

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
    it('een creditfactuur is geld terug, geen gewone factuur, ook al staat er een factuurnummer op', () => {
        expect(s('Test BV\nCreditfactuur\nFactuurnummer 1\nFactuurdatum 1-11-2026')).toBe('credit');
        expect(s('Test BV\nCREDIT NOTA 12\nfactuur 1')).toBe('credit');
        expect(s('Credit note\nInvoice number 1')).toBe('credit');
        expect(s('Factuurnummer 1', 'Creditfactuur_12.pdf')).toBe('credit');
    });
    it('het woord mag overal bovenin staan: de pdf-lezer plakt tekst op dezelfde hoogte aan elkaar', () => {
        for (const regel of ['Testslager BV CREDITNOTA', 'Soort: Creditfactuur', 'CREDIT-NOTA 4', 'Kredietnota', 'Factuur (credit)', 'Creditering factuur 11', 'Verkoopcreditfactuur 3']) {
            expect(s(`${regel}\nFactuurnummer 1`), regel).toBe('credit');
        }
        for (const regel of ['Factuur - credit', 'Type: Credit', 'Retourfactuur 3', 'Creditfacturen', 'Gutschrift 3']) expect(s(`${regel}\nFactuurnummer 1`), regel).toBe('credit');
        expect(s('CREDITNOTA 3\nBetaalvoorwaarden: 14 dagen')).toBe('credit');
    });
    it('komt de creditnota pas na de factuur zelf, of staat hij alleen in het onderwerp, dan weten we het niet zeker', () => {
        expect(s('Factuur 12\nGehakt 20,00\nCreditnota 9 verrekend -10,00')).toBe('misschien_credit');
        expect(s('Factuur 12\nWacht op uw creditnota bij retour')).toBe('misschien_credit');
        expect(s('Factuurnummer 1', '12.pdf', 'Creditnota C-12')).toBe('misschien_credit');
        expect(s(null, 'scan.pdf', 'Creditnota C-12')).toBe('misschien_credit');
    });
    it('een zinnetje over retouren maakt van een gewone factuur geen creditfactuur', () => {
        expect(s('Factuur 12\nBinnen 7 dagen melden, daarna volgt geen creditnota')).toBe('factuur');
        expect(s('Factuur 12\nBij retour ontvangt u een creditnota')).toBe('misschien_credit'); // één klik van hem; andersom telt geld terug als uitgave
    });
    it('een echte creditfactuur telt nooit als gewone factuur, hoe hij er ook staat', () => {
        const papier = ['Dit is een creditfactuur', 'Dorpsstraat 12 A CREDITNOTA', 'Uw creditfactuur 3', 'De creditnota 3', 'Betreft: uw creditnota 3', 'Hierbij de creditnota', 'Factuurnummer 3 CREDITNOTA'];
        for (const regel of papier) for (const t of [`${regel}\nFactuurnummer 12`, `Factuurnummer 12\n${regel}`]) expect(s(t), t).toMatch(/credit/);
        for (const onderwerp of ['Creditnota bij factuur 12', 'Creditnota voor factuur 12', 'Factuur 12 en creditnota 3', 'Uw creditfactuur']) {
            expect(s(null, 'scan.pdf', onderwerp), onderwerp).toMatch(/credit/);
            expect(s('', 'IMG 1.jpg', onderwerp), onderwerp).toMatch(/credit/);
        }
        for (const onderwerp of ['Creditnota bij factuur 12', 'Creditnota voor factuur 12']) expect(s('Factuurnummer 12', '12.pdf', onderwerp), onderwerp).toMatch(/credit/);
        expect(s('Uw creditfactuur 3\nFactuurnummer 12')).toBe('credit');
    });
    it('staat het factuurwoord achter een naam of adres, dan blijven de voorwaarden eronder een regel op die factuur', () => {
        for (const onder of ['Algemene voorwaarden zijn van toepassing', 'Betalingsvoorwaarden: 14 dagen', 'Pakbon: 12', 'Offerte 3']) {
            expect(s(`Testslager BV FACTUUR\nTeststraat 1 Factuurnummer 12\nTotaal 50,00\n${onder}`), onder).toBe('factuur');
        }
        expect(s('Algemene voorwaarden\nDe factuur moet binnen 14 dagen betaald zijn')).toBe('voorwaarden');
    });
    it('noemt het onderwerp allebei, dan zegt het bestand zelf welke van de twee het is', () => {
        expect(s('Factuurnummer 12', 'a.pdf', 'Factuur 12 en creditnota 3')).toBe('factuur');
        expect(s('Creditnota 3\nFactuurnummer 12', 'b.pdf', 'Factuur 12 en creditnota 3')).toBe('credit');
    });
    it('een herinnering of voorwaarden die een creditnota noemen blijven dat', () => {
        expect(s('HERINNERING\nCreditnota 3 is nog niet verrekend')).toBe('herinnering');
        expect(s('Algemene voorwaarden\nBij retour volgt de creditnota', 'av.pdf')).toBe('voorwaarden');
    });
    it('gewone woorden met krediet of credit erin maken er geen creditfactuur van', () => {
        for (const regel of ['Betaald met creditcard', 'Creditcard: Visa', 'Factuur - credit card', 'Credit limiet 500', 'Kredietbeperking 2%', 'Crediteurnummer 44']) {
            expect(s(`Factuur 1\n${regel}`), regel).toBe('factuur');
        }
    });
    it('staat het pas ver onderaan, bij de voorwaarden, dan is het een gewone factuur', () => {
        expect(s(`Factuur 1\n${'regel\n'.repeat(30)}Creditnota 9 verrekend`)).toBe('factuur');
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

describe('isDuidelijkFactuur: strenger, voor mail waarvan we niet verwachten dat het een factuur is', () => {
    const d = (tekst: string | null, naam = '1.pdf') => isDuidelijkFactuur({ tekst, naam });
    it('het papier noemt zichzelf zo, of heeft een factuurnummer of -datum', () => {
        for (const t of ['Test BV\nFACTUUR', 'Testslager BV FACTUUR', 'Klant 4 Factuurnummer: 12', 'Test\nFactuurdatum 1-10-2026', 'Verzamelfactuur 12', 'Invoice number INV-1', 'Test Inc. Invoice', 'Betreft: factuur 12', 'Uw factuur van oktober', 'Factuur oktober 2026', 'Nota 12', 'Rekening 12', 'Receipt']) expect(d(t), t).toBe(true);
        expect(d(null, 'Termijnfactuur 3.pdf')).toBe(true);
    });
    it('een contract dat over facturen praat is er geen', () => {
        for (const t of ['Huurovereenkomst\nBetaling binnen 14 dagen na ontvangst van de factuur door huurder', 'Voorstel\nDe factuur volgt na afloop', 'Betaling na ontvangst van de factuur', 'Rekeningnummer 12', 'Rekening houden met', 'Factuuradres: Teststraat 1', null]) expect(d(t), String(t)).toBe(false);
    });
});
