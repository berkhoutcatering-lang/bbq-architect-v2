import { describe, expect, it } from 'vitest';
import { besteltijdZin, leesBesteltijd, schrijfBesteltijd, sluitingZin, volgendeSluiting } from './besteltijd';

describe('besteltijd lezen en schrijven', () => {
    it('leest dagen en een tijd', () => {
        expect(leesBesteltijd('di do 15:00')).toEqual({ dagen: [2, 4], tijd: '15:00' });
        expect(leesBesteltijd('Do, di voor 9.30')).toEqual({ dagen: [2, 4], tijd: '09:30' });
    });
    it('mag zonder tijd', () => {
        expect(leesBesteltijd('ma')).toEqual({ dagen: [1], tijd: null });
    });
    it('is niets zonder dag, of als er iets staat wat het niet begrijpt', () => {
        expect(leesBesteltijd('15:00')).toBeNull();
        expect(leesBesteltijd('')).toBeNull();
        expect(leesBesteltijd(null)).toBeNull();
        expect(leesBesteltijd('di 25:00')).toBeNull();
        expect(leesBesteltijd('dinsdag om de week')).toBeNull();
    });
    it('heen en terug geeft hetzelfde', () => {
        expect(schrijfBesteltijd({ dagen: [4, 2, 2], tijd: '15:00' })).toBe('di do 15:00');
        expect(schrijfBesteltijd({ dagen: [], tijd: '15:00' })).toBeNull();
        expect(leesBesteltijd(schrijfBesteltijd({ dagen: [1, 7], tijd: null }))).toEqual({ dagen: [1, 7], tijd: null });
    });
    it('zegt het in gewone woorden', () => {
        expect(besteltijdZin({ dagen: [2, 4], tijd: '15:00' })).toBe('Dinsdag en donderdag, voor 15:00');
        expect(besteltijdZin({ dagen: [1, 3, 5], tijd: null })).toBe('Maandag, woensdag en vrijdag');
    });
});

describe('volgende sluiting', () => {
    const b = { dagen: [2, 4], tijd: '15:00' };
    it('vandaag, zolang het nog geen tijd is', () => {
        expect(volgendeSluiting(b, '2027-01-05', '11:20')).toEqual({ dag: '2027-01-05', tijd: '15:00' });
        expect(volgendeSluiting(b, '2027-01-05', '15:00')).toEqual({ dag: '2027-01-07', tijd: '15:00' });
    });
    it('op maandag de dinsdag, na donderdag de dinsdag erna', () => {
        expect(volgendeSluiting(b, '2027-01-04', '09:30')?.dag).toBe('2027-01-05');
        expect(volgendeSluiting(b, '2027-01-08', '09:30')?.dag).toBe('2027-01-12');
    });
    it('zonder tijd telt de hele dag', () => {
        expect(volgendeSluiting({ dagen: [2], tijd: null }, '2027-01-05', '23:00')).toEqual({ dag: '2027-01-05', tijd: null });
    });
    it('één dag per week, net voorbij: volgende week', () => {
        expect(volgendeSluiting({ dagen: [2], tijd: '15:00' }, '2027-01-05', '16:00')?.dag).toBe('2027-01-12');
    });
    it('zinnen', () => {
        expect(sluitingZin({ dag: '2027-01-05', tijd: '15:00' }, '2027-01-05')).toBe('Vandaag voor 15:00 weg');
        expect(sluitingZin({ dag: '2027-01-06', tijd: null }, '2027-01-05')).toBe('Morgen weg');
        expect(sluitingZin({ dag: '2027-01-07', tijd: '15:00' }, '2027-01-05')).toBe('Donderdag voor 15:00 weg');
    });
});
