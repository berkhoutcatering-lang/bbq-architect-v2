import { describe, expect, it } from 'vitest';
import { herinneringen, isHerinnering, type HerinneringMail } from './herinnering';

const mail = (id: string, onderwerp: string, p: Partial<HerinneringMail> = {}): HerinneringMail => ({ id, onderwerp, van_naam: 'Proefhandel', van_email: 'admin@proefhandel.nl', stukje: '', ontvangen_at: `2026-12-${id.padStart(2, '0')}T09:00:00Z`, heeft_bijlage: false, factuur_bedrag_cents: null, ...p });

describe('betalingsherinneringen', () => {
    it('herkent herinneringen en aanmaningen', () => {
        for (const o of ['Laatste sommatie factuur 12', 'Openstaande rekening', 'Herinneringsfactuur 12', 'Betalingsachterstand', 'Reminder invoice 12', 'Tweede aanmaning', 'Aanmaningen', 'Factuurherinnering', 'Achterstallige betaling', 'RE: Herinnering factuur 12', 'Betalingsherinnering 901', 'Aanmaning factuur 12', 'Herinnering openstaande facturen', 'Tweede herinnering: factuur 88', 'Openstaande posten', 'Payment reminder', 'RE: Betalingsherinnering - Factuur 88', 'Fwd: Betalingsherinnering — Factuur 88', 'Herinnering: rekening 88', 'Achterstallige facturen', 'Herinnering: uw rekening van oktober', 'Herinnering uw rekening 88', 'Herinnering: je rekening staat nog open', 'Herinnering: open rekening 12', 'Achterstallige huur', 'Achterstallige premie', 'Achterstallige termijnen', 'Betaling achterstallig', 'Huurachterstand november', 'Factuur 88 is verlopen', 'Onbetaalde factuur 12', 'Uw incasso is mislukt', 'Past due invoice 12', 'Mahnung', 'Zahlungserinnerung'])
            expect(isHerinnering({ onderwerp: o, stukje: '' }), o).toBe(true);
        expect(isHerinnering({ onderwerp: 'Herinnering klant 12', stukje: 'Volgens onze administratie is dit nog niet betaald.' })).toBe(true);
    });
    it('gewone mail met het woord herinnering telt niet', () => {
        for (const o of ['Een herinnering om je aankoop te beoordelen', 'Reminder: maak jouw collega nog lid', 'Machtigen voor automatische incasso', 'Factuur 901', 'Herinnering: houd rekening met drukte rond de feestdagen', 'Herinnering: bevestig je rekening', 'Achterstallig onderhoud aan uw dak?', 'Achterstallige vakantiedagen', 'Achterstallige administratie', 'Herinnering: hou rekening met drukte', 'Herinnering: open vandaag een zakelijke rekening', 'Herinnering: controleer je rekeningnummer', 'Je betalingsherinnering is verzonden', 'Openstaande post bij PostNL', 'Je abonnement is verlopen', 'Machtiging incasso', null])
            expect(isHerinnering({ onderwerp: o, stukje: 'Laat weten wat je vond.' }), String(o)).toBe(false);
    });
    it('een antwoord op onze eigen herinnering, een automatisch antwoord en een teruggekomen mail tellen niet', () => {
        for (const [o, van] of [['Re: Betalingsherinnering — Factuur F-12 — Proefzaak', 'klant@voorbeeld.test'], ['Antw: RE: Betalingsherinnering — Factuur F-12 — Proefzaak', 'klant@voorbeeld.test'], ['Automatisch antwoord: Betalingsherinnering — Factuur F-12', 'klant@voorbeeld.test'], ['Automatic reply: Payment reminder', 'klant@voorbeeld.test'], ['Undeliverable: Betalingsherinnering', 'x@voorbeeld.test'], ['Betalingsherinnering', 'MAILER-DAEMON@voorbeeld.test']])
            expect(isHerinnering({ onderwerp: o, stukje: '', van_email: van }), o).toBe(false);
    });
    it('twee leveranciers via hetzelfde boekhoudpakket blijven twee regels', () => {
        const uit = herinneringen([mail('3', 'Betalingsherinnering', { van_email: 'noreply@pakket.test', van_naam: 'Brouwer A' }), mail('4', 'Aanmaning', { van_email: 'noreply@pakket.test', van_naam: 'Bakker B' }), mail('5', 'Aanmaning', { van_email: null, van_naam: null }), mail('6', 'Aanmaning', { van_email: null, van_naam: null })]);
        expect(uit.map((h) => [h.van, h.aantal])).toEqual([['onbekende afzender', 1], ['onbekende afzender', 1], ['Bakker B', 1], ['Brouwer A', 1]]);
    });
    it('één regel per afzender, nieuwste eerst, bedragen nooit opgeteld', () => {
        const uit = herinneringen([mail('3', 'Betalingsherinnering A', { factuur_bedrag_cents: 12740 }), mail('9', 'Aanmaning B', { factuur_bedrag_cents: 5000 }), mail('10', 'Betalingsherinnering', { van_email: 'x@anders.nl', van_naam: null })]);
        expect(uit.map((h) => [h.mailId, h.aantal])).toEqual([['10', 1], ['9', 2]]);
        expect(uit[1].onder.replace(/\s/g, ' ')).toBe('€ 50,00 en € 127,40 · laatste mail 9 december');
        expect(uit[0].titel).toBe('Betalingsherinnering van x@anders.nl');
    });
    it('zegt waar het bedrag staat als het niet gelezen is', () => {
        const onder = (p: Partial<HerinneringMail>) => herinneringen([mail('9', 'Betalingsherinnering', p)])[0].onder;
        expect(onder({ heeft_bijlage: true })).toBe('Kijk in de mail of de bijlage voor het bedrag · 9 december');
        expect(onder({ heeft_bijlage: true, stukje: 'Wij missen nog 127,40 euro' })).toBe('Het bedrag staat in de mail · 9 december');
        expect(onder({ heeft_bijlage: true, stukje: 'Er staat nog € 12,50 open' })).toBe('Het bedrag staat in de mail · 9 december');
        expect(onder({})).toBe('Kijk in de mail voor het bedrag · 9 december');
    });
});
