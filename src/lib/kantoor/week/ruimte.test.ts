import { describe, expect, it } from 'vitest';
import { berekenActie, lees, telWerk, vergelijk, type Actie } from './ruimte';

const a: Actie = { naam: 'Navulling', voorraad: 14, vraag: 8, stukCent: 1050, vastCent: 400, maken: [6, 2], inpakken: [5, 3] };
const di = { dag: '2027-01-05', vrij: 30 };
const za = { dag: '2027-01-09', vrij: 35 };

describe('ruimte op het weekbord', () => {
    it('bundelt open taken en voorstellen zonder de keukenklus twee keer te tellen', () => {
        expect(telWerk([{ dag: di.dag, regels: [
            { soort: 'keuken', klaar: false, klusId: 1 },
            { soort: 'voorbereiding', klaar: false, taken: [{ klaar: true, minuten: 80 }, { klaar: false, minuten: 6 }, { klaar: false, minuten: null }] },
            { soort: 'afhalen', klaar: false }, { soort: 'maken', klaar: true },
        ] }], [{ dag: di.dag, id: 1, klaar: false, minuten: 20 }],
        [{ dag: di.dag, minuten: 7 }, { dag: za.dag, minuten: 4 }])).toEqual([{ dag: di.dag, bekend: 33, onbekend: 2 }]);
    });
    it('gebruikt geen duur van een andere dag of van een ontbrekende klus', () => {
        expect(telWerk([{ dag: za.dag, regels: [1, 2].map(klusId => ({ soort: 'keuken', klaar: false, klusId })) }],
            [{ dag: di.dag, id: 1, klaar: false, minuten: 20 }], [{ dag: za.dag }])[0]).toMatchObject({ bekend: 0, onbekend: 3 });
    });
    it('rekent met centen en afzonderlijke dagen', () => {
        expect(berekenActie(a, di, za, 2400)).toMatchObject({ aantal: 8, maakMin: 22, pakMin: 29, cent: 5960, grens: 'vraag' });
    });
    it('telt bij één dag beide opstarttijden en beide bewerkingen', () => {
        expect(berekenActie(a, di, di, 2400)).toMatchObject({ aantal: 3, minuten: 26, grens: 'dagtijd' });
    });
    it('geeft geen advies zonder hulp', () => {
        expect(vergelijk([a], di, { ...za, vrij: 0 }, 2400, 0)?.beste).toBeNull();
    });
    it('bewaakt voorraad, ondergrens en verlies', () => {
        expect(berekenActie({ ...a, voorraad: 1 }, di, za, 2400)?.aantal).toBe(1);
        expect(vergelijk([a], di, za, 2400, 5961)?.beste).toBeNull();
        expect(vergelijk([{ ...a, stukCent: 5 }], di, za, 2400, 0)?.beste).toBeNull();
    });
    it('kiest bij gelijke opbrengst de kortste klus', () => {
        expect(vergelijk([a, { ...a, naam: 'Kort', maken: [5, 2], vastCent: 440 }], di, za, 2400, 5960)?.beste?.naam).toBe('Kort');
    });
    it('weigert ongeldige invoer', () => {
        for (const x of ['', '-1', '3.2', '1e3', '  ', 'NaN']) expect(lees(x)).toBeNaN();
        expect(lees('12,3', true)).toBe(1230);
        expect(lees('0.01', true)).toBe(1);
        expect(lees('0,001', true)).toBeNaN();
        expect(vergelijk([a], za, di, 2400, 0)).toBeNull();
        expect(vergelijk([a], di, za, NaN, 0)).toBeNull();
        expect(vergelijk([a], di, { ...di, vrij: 4 }, 2400, 0)).toBeNull();
        expect(vergelijk([{ ...a, maken: [1, 0] }], di, za, 2400, 0)).toBeNull();
    });
    it('overschrijdt geen enkele grens bij 2500 combinaties', () => {
        for (let x = 0; x < 50; x++) for (let y = 0; y < 50; y++) {
            const r = berekenActie(a, { ...di, vrij: x }, { ...za, vrij: y }, 2400)!;
            expect(r.maakMin <= x && r.pakMin <= y && r.aantal <= a.voorraad && r.aantal <= a.vraag).toBe(true);
        }
    });
});
