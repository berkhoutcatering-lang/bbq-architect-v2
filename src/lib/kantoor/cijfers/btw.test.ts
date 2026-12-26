import { describe, expect, it } from 'vitest';
import { computeBtwAangifte, quarterPeriod } from '@/lib/financeAnalytics';
import { btwKwartaal, btwStand, btwTaak } from './btw';

const K4 = quarterPeriod(2026, 4);
const leeg = computeBtwAangifte([], [], K4, []);
const bron = { zonderDatum: 0, concepten: 0, kassaFout: null, kassabonVragen: [] as string[], vastgezet: false };

describe('welk kwartaal', () => {
    it.each([
        ['2026-12-25', 2026, 4], ['2027-01-04', 2026, 4], ['2027-01-31', 2026, 4], ['2027-02-01', 2027, 1], ['2027-04-15', 2027, 1],
    ])('%s', (dag, year, quarter) => expect(btwKwartaal(dag)).toMatchObject({ year, quarter }));
});

describe('de stand van de btw', () => {
    it('loopt nog: het bedrag verandert nog', () => {
        expect(btwStand(K4, leeg, bron, '2026-12-25')).toMatchObject({ naam: 'vierde kwartaal 2026', fase: 'loopt', deadline: '2027-01-31', dagenOver: 37, punten: [] });
    });
    it('voorbij en nog niet vastgezet: klaarzetten', () => {
        expect(btwStand(K4, leeg, bron, '2027-01-04')).toMatchObject({ fase: 'klaarzetten', dagenOver: 27 });
        expect(btwStand(K4, leeg, { ...bron, vastgezet: true }, '2027-01-04').fase).toBe('vastgezet');
    });
    it('noemt alles wat het bedrag nog verandert, in gewone taal', () => {
        const r = { ...leeg, voorbelasting_onbevestigd_count: 3, voorbelasting_onbevestigd: 41.2, gaten: [{}, {}] as never, gaten_bedrag: 250, saldo: 812.4, rubriek_5a: 1000, rubriek_5b: 187.6 };
        const s = btwStand(K4, r, { zonderDatum: 2, concepten: 1, kassaFout: 'Toonbank niet te lezen: weg', kassabonVragen: ['F-1: de factuur is € 20,00 en kassabon T1-000001 is € 10,00'], vastgezet: false }, '2027-01-04');
        expect(s).toMatchObject({ verschuldigdCents: 100000, voorbelastingCents: 18760, saldoCents: 81240 });
        expect(s.punten.map((p) => [p.id, p.titel])).toEqual([
            ['kassa', 'De kassa was niet te lezen'], ['datum', '2 bonnen zonder datum'], ['bonnen', '3 bonnen nog bevestigen'], ['tarief', '2 regels zonder btw-tarief'], ['kassabon', '1 factuur met een kassabon nakijken'], ['concepten', '1 factuur is nog een concept'],
        ]);
        expect(s.punten.every((p) => p.href.startsWith('/') && !/undefined|NaN/.test(p.zin))).toBe(true);
    });
    it('is hij vastgezet, dan zijn er geen punten meer', () => {
        expect(btwStand(K4, { ...leeg, voorbelasting_onbevestigd_count: 3 }, { ...bron, vastgezet: true }, '2027-01-04').punten).toEqual([]);
    });
});

describe('btw op de voordeur', () => {
    it('pas als het kwartaal voorbij is, en weg als hij vastgezet is', () => {
        expect(btwTaak('2026-12-31', false)).toBeNull();
        expect(btwTaak('2027-01-04', true)).toBeNull();
        expect(btwTaak('2027-02-02', false)).toBeNull();
        expect(btwTaak('2027-01-04', false)).toMatchObject({ titel: 'Btw vierde kwartaal klaarzetten', onder: 'Uiterlijk 31 januari indienen', rand: 'Btw', ruimte: 'cijfers', href: '/kantoor/ruimte/cijfers' });
    });
    it('de laatste week kan hij niet meer wachten', () => {
        expect(btwTaak('2027-01-23', false)!.rand).toBe('Btw');
        expect(btwTaak('2027-01-24', false)).toMatchObject({ rand: null, onder: 'Nog 7 dagen, uiterlijk 31 januari' });
        expect(btwTaak('2027-01-30', false)!.onder).toBe('Nog 1 dag, uiterlijk 31 januari');
        expect(btwTaak('2027-01-31', false)!.onder).toBe('Vandaag is de laatste dag');
    });
});
