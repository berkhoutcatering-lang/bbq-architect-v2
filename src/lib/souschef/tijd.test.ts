import { describe, expect, it } from 'vitest';
import { amsterdamDatum, amsterdamIso, dagNaam, herinnerMoment, plusDag, vandaagNog, wanneerTekst } from './tijd';

describe('amsterdamDatum', () => {
    it('om 00:30 in Amsterdam is het de nieuwe dag', () => {
        expect(amsterdamDatum(new Date('2026-12-03T23:30:00Z'))).toBe('2026-12-04');
    });
    it('overdag gewoon dezelfde dag', () => {
        expect(amsterdamDatum(new Date('2026-12-03T11:00:00Z'))).toBe('2026-12-03');
    });
});

describe('amsterdamIso en plusDag', () => {
    it('zomertijd: 19:45 op 1 juli is +02:00', () => {
        expect(amsterdamIso('2027-07-01', '19:45')).toBe('2027-07-01T19:45:00+02:00');
    });
    it('wintertijd: +01:00', () => {
        expect(amsterdamIso('2026-12-03', '08:00')).toBe('2026-12-03T08:00:00+01:00');
    });
    it('plusDag over de jaarwisseling', () => {
        expect(plusDag('2026-12-31', 1)).toBe('2027-01-01');
        expect(plusDag('2027-01-01', -1)).toBe('2026-12-31');
    });
});

describe('dagNaam', () => {
    it('schrijft de dag uit', () => {
        expect(dagNaam('2026-12-05')).toBe('zaterdag 5 december');
    });
    it('ander jaar dan nu: met jaartal', () => {
        expect(dagNaam('2027-01-02', '2026-12-30')).toBe('zaterdag 2 januari 2027');
    });
});

describe('herinnerMoment', () => {
    it('vanavond is vandaag 19:45 in Amsterdam', () => {
        expect(herinnerMoment('vanavond', new Date('2026-12-02T11:00:00Z'))).toBe('2026-12-02T19:45:00+01:00');
    });
    it('morgenochtend na middernacht is de dag erna van de Amsterdamse datum', () => {
        expect(herinnerMoment('morgenochtend', new Date('2026-12-02T23:30:00Z'))).toBe('2026-12-04T08:00:00+01:00');
    });
    it('op de dag van de zomertijdwissel', () => {
        expect(herinnerMoment('vanavond', new Date('2027-03-28T10:00:00Z'))).toBe('2027-03-28T19:45:00+02:00');
        expect(herinnerMoment('morgenochtend', new Date('2027-10-30T12:00:00Z'))).toBe('2027-10-31T08:00:00+01:00');
    });
    it('zelf gekozen datum en tijd, geen moment, en onzin', () => {
        expect(herinnerMoment({ datum: '2026-07-01', tijd: '09:30' }, new Date())).toBe('2026-07-01T09:30:00+02:00');
        expect(herinnerMoment('geen', new Date())).toBeNull();
        expect(() => herinnerMoment({ datum: '2026-02-31', tijd: '10:00' }, new Date())).toThrow(/datum/i);
        expect(() => herinnerMoment({ datum: '2026-02-03', tijd: '25:00' }, new Date())).toThrow(/tijd/i);
    });
});

describe('wanneerTekst', () => {
    it('vandaag de klok, morgen erbij, ander jaar met jaartal', () => {
        const NU = new Date('2026-12-02T11:00:00Z');
        expect(wanneerTekst(null, NU)).toBe('—');
        expect(wanneerTekst('2026-12-02T18:45:00Z', NU)).toBe('19:45');
        expect(wanneerTekst('2026-12-03T07:00:00Z', NU)).toBe('morgen 08:00');
        expect(wanneerTekst('2026-12-04T18:45:00Z', NU)).toBe('vr 4 dec 19:45');
        expect(wanneerTekst('2027-01-08T08:00:00Z', NU)).toBe('vr 8 jan 2027 09:00');
    });
});

describe('vandaagNog', () => {
    it('open, vandaag of eerder of zonder moment; zonder moment achteraan', () => {
        const n = (id: string, herinner_at: string | null, status = 'open') => ({ id, herinner_at, status });
        const uit = vandaagNog([
            n('zonder', null),
            n('avond', '2026-12-02T18:45:00Z'),
            n('gisteren', '2026-12-01T09:00:00Z'),
            n('morgen', '2026-12-03T07:00:00Z'),
            n('nacht', '2026-12-02T23:30:00Z'),
            n('klaar', '2026-12-02T08:00:00Z', 'gedaan'),
        ], '2026-12-02');
        expect(uit.map((x) => x.id)).toEqual(['gisteren', 'avond', 'zonder']);
    });
});
