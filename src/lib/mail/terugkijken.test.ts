import { describe, expect, it } from 'vitest';
import { isInhaalmail, terugkijkVanaf } from './terugkijken';

const vanaf = (nu: string) => terugkijkVanaf(new Date(nu)).toISOString();

describe('terugkijkVanaf: tot waar de app terugkijkt naar facturen', () => {
    it('eind december: tot het begin van het kwartaal, 1 oktober in Nederland', () => {
        expect(vanaf('2026-12-28T04:30:00Z')).toBe('2026-09-30T22:00:00.000Z');
    });
    it('in januari nog steeds 1 oktober: de aangifte over dat kwartaal mag tot en met 31 januari', () => {
        expect(vanaf('2027-01-02T04:30:00Z')).toBe('2026-09-30T22:00:00.000Z');
        expect(vanaf('2027-01-31T22:30:00Z')).toBe('2026-09-30T22:00:00.000Z');
    });
    it('is de aangifte voorbij, dan niet meer: gewoon 45 dagen, of het nieuwe kwartaal als dat verder terug is', () => {
        expect(vanaf('2027-02-02T04:30:00Z')).toBe('2026-12-19T04:30:00.000Z');
        expect(vanaf('2027-03-30T04:30:00Z')).toBe('2026-12-31T23:00:00.000Z');
    });
    it('ook bij de andere kwartalen telt de laatste dag van de aangifte nog mee', () => {
        expect(vanaf('2027-04-30T21:30:00Z')).toBe('2026-12-31T23:00:00.000Z');
        expect(vanaf('2027-07-31T21:30:00Z')).toBe('2027-03-31T22:00:00.000Z');
        expect(vanaf('2027-10-31T22:30:00Z')).toBe('2027-06-30T22:00:00.000Z');
    });
});

describe('isInhaalmail: oude mail die pas later is opgehaald', () => {
    const m = (ontvangen_at: string | null, created_at: string | null) => isInhaalmail({ ontvangen_at, created_at });
    it('een factuur van november die op 28 december in de app komt, is oude mail', () => {
        expect(m('2026-11-11T09:00:00Z', '2026-12-28T04:31:00Z')).toBe(true);
    });
    it('gewone mail niet: ook niet de oudste van de eerste ophaalronde, of na weken zonder koppeling', () => {
        expect(m('2026-12-28T04:00:00Z', '2026-12-28T04:31:00Z')).toBe(false);
        expect(m('2026-11-24T12:03:09Z', '2026-12-08T12:02:54Z')).toBe(false);
        expect(m('2026-12-01T09:00:00Z', '2026-12-28T04:31:00Z')).toBe(false);
    });
    it('weten we de tijden niet, dan is het gewone mail: niets valt stil weg', () => {
        expect(m(null, '2026-12-28T04:31:00Z')).toBe(false);
        expect(m('2026-11-11T09:00:00Z', null)).toBe(false);
        expect(isInhaalmail({})).toBe(false);
    });
});
