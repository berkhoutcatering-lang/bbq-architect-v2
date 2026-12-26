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
