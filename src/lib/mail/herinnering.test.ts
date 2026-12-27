import { describe, expect, it } from 'vitest';
import { herinneringen, isHerinnering, type HerinneringMail } from './herinnering';

const mail = (id: string, onderwerp: string, p: Partial<HerinneringMail> = {}): HerinneringMail => ({ id, onderwerp, van_naam: 'Proefhandel', van_email: 'admin@proefhandel.nl', stukje: '', ontvangen_at: `2026-12-${id.padStart(2, '0')}T09:00:00Z`, heeft_bijlage: false, factuur_bedrag_cents: null, ...p });

describe('betalingsherinneringen', () => {
    it('herkent herinneringen en aanmaningen', () => {
        for (const o of ['Betalingsherinnering 901', 'Aanmaning factuur 12', 'Herinnering openstaande facturen', 'Tweede herinnering: factuur 88', 'Openstaande posten', 'Payment reminder'])
            expect(isHerinnering({ onderwerp: o, stukje: '' }), o).toBe(true);
        expect(isHerinnering({ onderwerp: 'Herinnering klant 12', stukje: 'Volgens onze administratie is dit nog niet betaald.' })).toBe(true);
    });
    it('gewone mail met het woord herinnering telt niet', () => {
        for (const o of ['Een herinnering om je aankoop te beoordelen', 'Reminder: maak jouw collega nog lid', 'Machtigen voor automatische incasso', 'Factuur 901', null])
            expect(isHerinnering({ onderwerp: o, stukje: 'Laat weten wat je vond.' }), String(o)).toBe(false);
    });
    it('één regel per afzender, nieuwste eerst, bedragen nooit opgeteld', () => {
        const uit = herinneringen([mail('3', 'Betalingsherinnering A', { factuur_bedrag_cents: 12740 }), mail('9', 'Aanmaning B', { factuur_bedrag_cents: 5000 }), mail('10', 'Betalingsherinnering', { van_email: 'x@anders.nl', van_naam: null })]);
        expect(uit.map((h) => [h.mailId, h.aantal])).toEqual([['10', 1], ['9', 2]]);
        expect(uit[1].onder.replace(/\s/g, ' ')).toBe('€ 50,00 en € 127,40 · laatste mail 9 december');
        expect(uit[0].titel).toBe('Betalingsherinnering van x@anders.nl');
    });
    it('zegt waar het bedrag staat als het niet gelezen is', () => {
        const onder = (p: Partial<HerinneringMail>) => herinneringen([mail('9', 'Betalingsherinnering', p)])[0].onder;
        expect(onder({ heeft_bijlage: true })).toBe('Het bedrag staat alleen in de bijlage · 9 december');
        expect(onder({ heeft_bijlage: true, stukje: 'Er staat nog € 12,50 open' })).toBe('Het bedrag staat in de mail · 9 december');
        expect(onder({})).toBe('Er staat geen bedrag bij · 9 december');
    });
});
