import { describe, expect, it } from 'vitest';
import { formatContextForPrompt } from './ai-actions';

describe('wat de chat op Financiën te lezen krijgt', () => {
    const tekst = formatContextForPrompt({
        omzetTekst: ['Omzet 2026, zonder btw: € 1.200,00 (kassa € 1.000,00, facturen € 200,00).'],
        facturenKPIs: { aantal: 3, gefactureerd: 300, betaald: 200, openstaand: 100, verlopen: 50 },
        financienMaanden: [{ maand: 'december', offertes: 2, offerteBedrag: 900, uren: 7.5 }],
        financienJaar: 2026,
    });
    it('noemt de omzet zoals de pagina hem toont', () => expect(tekst).toContain('Omzet 2026, zonder btw: € 1.200,00'));
    it('noemt geaccepteerde offertes en uren apart, niet als omzet', () => {
        expect(tekst).toMatch(/december: 2 geaccepteerde offertes .*900.* 7,5 uur gewerkt/);
        expect(tekst).not.toMatch(/december: omzet/);
    });
    it('noemt facturen geen totale omzet', () => {
        expect(tekst).not.toContain('Totale omzet');
        expect(tekst).toMatch(/Openstaand: .*100/);
    });
});

describe('offertes en facturen in de chat', () => {
    const tekst = formatContextForPrompt({
        offertes: [{ id: 1, status: 'afgewezen', basis_prijs_pp: 100, aantal_gasten: 100 }, { id: 2, status: 'concept', basis_prijs_pp: 50, aantal_gasten: 100 }],
        facturen: [
            { id: 1, status: 'concept', items: [{ qty: 1, prijs: 1000, btw: 0 }] },
            { id: 2, status: 'verzonden', items: [{ qty: 1, prijs: 300, btw: 0 }] },
            { id: 3, status: 'vervallen', items: [{ qty: 1, prijs: 200, btw: 0 }] },
        ],
    });
    it('noemt offertes geen omzet', () => {
        expect(tekst).not.toMatch(/Totaal omzet/i);
        expect(tekst).toMatch(/Offertes \(2, geen omzet\)/);
    });
    it('een concept is niet openstaand, een vervallen factuur wel', () => {
        expect(tekst).toMatch(/Openstaand: €\s?500,00/);
        expect(tekst).toMatch(/Nog concept: €\s?1\.000,00/);
    });
});
