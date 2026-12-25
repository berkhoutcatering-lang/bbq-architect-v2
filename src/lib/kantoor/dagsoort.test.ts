import { describe, expect, it } from 'vitest';
import { eindeVanWeek, soortDag, volgendeWerkdag } from './dagsoort';

describe('de week van de winkel', () => {
    it('kent werkdagen, de zondag en de maandag', () => {
        /* 2027-01-03 is een zondag. */
        expect(['2027-01-03', '2027-01-04', '2027-01-05', '2027-01-06', '2027-01-07', '2027-01-08', '2027-01-09'].map(soortDag))
            .toEqual(['zondag', 'maandag', 'werk', 'werk', 'werk', 'werk', 'werk']);
    });
    it('wijst op zondag en maandag naar dinsdag', () => {
        expect(volgendeWerkdag('2027-01-03')).toBe('2027-01-05');
        expect(volgendeWerkdag('2027-01-04')).toBe('2027-01-05');
        expect(volgendeWerkdag('2027-01-09')).toBe('2027-01-09');
    });
    it('laat de week eindigen op zaterdag, ook over de jaargrens', () => {
        expect(eindeVanWeek('2026-12-27')).toBe('2027-01-02');
        expect(eindeVanWeek('2026-12-28')).toBe('2027-01-02');
        expect(eindeVanWeek('2027-01-02')).toBe('2027-01-02');
    });
});
