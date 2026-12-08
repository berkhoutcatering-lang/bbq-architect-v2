import { describe, expect, it } from 'vitest';
import { vindDatums } from './datums';

const NU = new Date('2026-12-08T08:00:00Z');

describe('vindDatums', () => {
    it('dag en maand zonder jaar: de eerstvolgende', () => {
        expect(vindDatums('Kan het op 14 juni?', NU)).toEqual(['2027-06-14']);
        expect(vindDatums('Op 20 december graag', NU)).toEqual(['2026-12-20']);
    });
    it('met weekdag en jaar', () => {
        expect(vindDatums('za 14 juni 2027 hebben we een feest', NU)).toEqual(['2027-06-14']);
    });
    it('cijfers met streepjes of schuine strepen', () => {
        expect(vindDatums('datum: 14-06-2027', NU)).toEqual(['2027-06-14']);
        expect(vindDatums('datum: 3/7/2027', NU)).toEqual(['2027-07-03']);
    });
    it('afkortingen van maanden', () => {
        expect(vindDatums('rond 5 sept of 12 okt.', NU)).toEqual(['2027-09-05', '2027-10-12']);
    });
    it('geen datum', () => {
        expect(vindDatums('Hoeveel kost een bbq voor 40 man?', NU)).toEqual([]);
    });
    it('onmogelijke datum telt niet', () => {
        expect(vindDatums('31 februari', NU)).toEqual([]);
        expect(vindDatums('45-13-2027', NU)).toEqual([]);
    });
    it('geen dubbelen, hooguit vijf', () => {
        expect(vindDatums('14 juni, 14 juni 2027 en 14-06-2027', NU)).toEqual(['2027-06-14']);
        expect(vindDatums('1 mei 2 mei 3 mei 4 mei 5 mei 6 mei 7 mei', NU)).toHaveLength(5);
    });
});
