import { describe, expect, it } from 'vitest';
import { herreken, vulAan } from './aanvul';
import { leesDatum, natel, type Factuurregel, type Lezing } from './lees';
import { keurPlek, plekNaarLezing } from './plek';
import { telregels } from './telling';

/* Alles hieronder is verzonnen. */
const r = (o: Partial<Factuurregel> & { regel: number }): Factuurregel => { const { regel, ...x } = o; return { nr: regel, omschrijving: '', leverancierscode: null, aantal: null, eenheid: null, inhoud: null, prijsCents: null, regeltotaalCents: null, btwPct: null, bijkomend: false, vindplaats: { pagina: 1, regel }, ...x }; };
const lezing = (regels: Factuurregel[], kop: Partial<Lezing['kop']> = {}): Lezing => ({ herkomst: 'ai', verdacht: [], nietGevonden: ['kop.btwCents', 'kop.totaalExclCents'], btwOnbewezen: true, regels,
    kop: { factuurnummer: 'T-1', datum: null, valuta: null, leverancierNaam: null, btwNummer: null, kvk: null, iban: null, orderref: null, totaalExclCents: null, btwCents: [], totaalInclCents: null, ...kop } });
const na = (l: Lezing, doc: string) => { const v = vulAan(l, doc); return { v, n: natel(v) }; };

describe('Btw en totalen die de AI liet liggen', () => {
    const doc = ['Testpils 10 2,00 21% € 20,00', 'Testfris 10 1,00 9% € 10,00', 'TOTAAL EXCL. BTW € 30,00', 'BTW 21% 4,20', 'BTW 9% 0,90', 'TOTAAL INCL. BTW € 35,10'];
    const regels = [r({ regel: 1, omschrijving: 'Testpils', aantal: 10, prijsCents: 200, regeltotaalCents: 2000, btwPct: 21 }), r({ regel: 2, omschrijving: 'Testfris', aantal: 10, prijsCents: 100, regeltotaalCents: 1000, btwPct: 9 })];
    it('btw zonder grondslag telt als hij precies uit de regels komt', () => {
        const { v, n } = na(lezing(regels), doc.join('\n'));
        expect(v.kop).toMatchObject({ totaalExclCents: 3000, totaalInclCents: 3510, btwCents: [{ pct: 21, cents: 420 }, { pct: 9, cents: 90 }] });
        expect([n.sluit, v.nietGevonden]).toEqual([true, []]);
    });
    it('alleen "Subtotaal" en "Totaal" is ook goed, en statiegeld met 0% hoef je niet te tellen', () => {
        const d = '12 x Testpils € 2,00 € 24,00 21%\n12 x Testpils statiegeld blik € 0,15 € 1,80 0%\nSubtotaal € 25,80\n21% btw over € 24,00 € 5,04\n0% btw over € 1,80 € 0,00\nTotaal € 30,84';
        const k = keurPlek(d, JSON.stringify({ blok: 1, regels: [{ p: 1, r: 1, soort: 'artikel', oms: 'Testpils', aantal: 12, prijs: 200, totaal: 2400, btw: 21 }, { p: 1, r: 2, soort: 'emballage', oms: 'Testpils statiegeld blik', aantal: 12, prijs: 15, totaal: 180, btw: 0 }] }));
        const { v, n } = na(plekNaarLezing(k, d), d);
        expect([v.kop.totaalExclCents, v.kop.totaalInclCents, n.sluit, telregels(v).map((x) => x.nr)]).toEqual([2580, 3084, true, [1]]);
    });
    it('een cent ernaast, een extra tarief of twee totalen: niets aanvullen', () => {
        for (const [van, naar] of [['4,20', '4,21'], ['BTW 9% 0,90', 'BTW 9% 0,90\nBTW 6% 0,60'], ['TOTAAL INCL. BTW € 35,10', 'TOTAAL INCL. BTW € 35,10\nTe betalen € 36,10']]) {
            expect(na(lezing(regels), doc.join('\n').replace(van, naar)).n.sluit).toBe(false);
        }
    });
    it('btw per regel afgerond mag ook, iets anders niet', () => {
        const drie = [1, 2, 3].map((regel) => r({ regel, omschrijving: `Wijn ${regel}`, aantal: 1, prijsCents: 112, regeltotaalCents: 112, btwPct: 21 }));
        const d = (btw: string, incl: string) => ['Wijn 1 1 1,12 21% 1,12', 'Wijn 2 1 1,12 21% 1,12', 'Wijn 3 1 1,12 21% 1,12', 'Totaal exclusief BTW € 3,36', `BTW hoog tarief € ${btw}`, `Totaal te voldoen € ${incl}`].join('\n');
        /* 3,36 × 21% = 0,71; per regel 0,24 × 3 = 0,72. */
        expect([na(lezing(drie), d('0,71', '4,07')).n.sluit, na(lezing(drie), d('0,72', '4,08')).n.sluit, na(lezing(drie), d('0,73', '4,09')).n.sluit]).toEqual([true, true, false]);
    });
});

describe('Geen tarief per regel', () => {
    const regels = [r({ regel: 1, omschrijving: 'Doos A', aantal: 0.5, prijsCents: 5525, regeltotaalCents: 2763 }), r({ regel: 2, omschrijving: 'Doos B', aantal: 0.25, prijsCents: 9825, regeltotaalCents: 2456 }), r({ regel: 3, omschrijving: 'Doos C', aantal: 0.5, prijsCents: 9825, regeltotaalCents: 4913 })];
    const doc = (excl: string, btw: string, incl: string) => ['0,5 Doos A € 55,25 € 27,63', '0,25 Doos B € 98,25 € 24,56', '0,5 Doos C € 98,25 € 49,13', `Totaal exclusief BTW € ${excl}`, `BTW 21,00% € ${btw}`, `Totaal te betalen € ${incl}`].join('\n');
    it('één tarief over het hele totaal geldt voor elke regel, en halve dozen mogen op de onafgeronde som uitkomen', () => {
        /* Onafgerond 27,625 + 24,5625 + 49,125 = 101,3125; de afgeronde regels samen zijn 101,32. */
        const { v, n } = na(lezing(regels), doc('101,31', '21,28', '122,59'));
        expect([v.regels.map((x) => x.btwPct), n]).toEqual([[21, 21, 21], { sluit: true, totaalCents: 10131 }]);
    });
    it('een cent verschil die niet uit de afronding komt, stopt nog steeds', () => {
        expect(na(lezing(regels), doc('101,30', '21,27', '122,57')).n.sluit).toBe(false);
        const heel = [r({ regel: 1, omschrijving: 'Doos A', aantal: 2, prijsCents: 1000, regeltotaalCents: 2000, btwPct: 21 })];
        expect(natel({ ...lezing(heel, { totaalExclCents: 1999, totaalInclCents: 2419, btwCents: [{ pct: 21, cents: 420 }] }), btwOnbewezen: false }).sluit).toBe(false);
    });
});

describe('Geen stukprijs gedrukt', () => {
    const doc = (regel1: string) => [regel1, 'Totaal excl btw € 21,60', 'Btw hoog 21% (€ 21,60) € 4,54', 'Totaal te betalen € 26,14'].join('\n');
    const l = (o: Partial<Factuurregel> = {}) => lezing([r({ regel: 1, omschrijving: 'Testblond', aantal: 12, regeltotaalCents: 2160, btwPct: 21, ...o })]);
    it('uitgerekend uit aantal en regeltotaal, en dat staat erbij', () => {
        const { v, n } = na(l(), doc('12 Testblond € 21,60 21%'));
        expect([v.regels[0].prijsCents, n.sluit, v.afgeleid?.length]).toEqual([180, true, 1]);
    });
    it('niet als het niet op de cent uitkomt of er nog een getal op de regel staat', () => {
        expect(na(l({ aantal: 7 }), doc('7 Testblond € 21,60 21%')).v.regels[0].prijsCents).toBeNull();
        expect(na(l(), doc('12 Testblond 24 € 21,60 21%')).v.regels[0].prijsCents).toBeNull();
    });
});

describe('Korting', () => {
    it('de gedrukte nettoprijs is de prijs', () => {
        const doc = 'W1 Testwijn 60 6,95 25,0% 5,21 21 % € 312,60';
        const k = keurPlek(doc, JSON.stringify({ blok: 1, regels: [{ p: 1, r: 1, soort: 'artikel', code: 'W1', oms: 'Testwijn', aantal: 60, prijs: 695, kortingPct: 25, totaal: 31260, btw: 21 }] }));
        expect(plekNaarLezing(k, doc).regels[0]).toMatchObject({ prijsCents: 521, kortingPct: null, btwPct: 21, regeltotaalCents: 31260 });
    });
    it('een kortingsregel met de naam van een bier komt niet op de tellijst', () => {
        expect(telregels(lezing([r({ regel: 1, omschrijving: 'Testpils', aantal: 12, prijsCents: 180, regeltotaalCents: 2160 }), r({ regel: 2, omschrijving: 'Testpils', aantal: 12, prijsCents: -4, regeltotaalCents: -48 })])).map((x) => x.nr)).toEqual([1]);
    });
});

it('opnieuw narekenen vindt verschoven regels terug, en stopt als er één weg is', () => {
    const l = lezing([r({ regel: 9, omschrijving: 'Testblond', aantal: 12, prijsCents: 180, regeltotaalCents: 2160, btwPct: 21 })]);
    const doc = 'Factuur\n12 Testblond 1,80 € 21,60 21%\nTotaal excl btw € 21,60\nBtw 21% € 4,54\nTotaal incl btw € 26,14';
    expect(herreken(l, doc)).toMatchObject({ natelling: { sluit: true }, lezing: { regels: [{ vindplaats: { pagina: 1, regel: 2 } }] } });
    expect(herreken(l, doc.replace('Testblond', 'Iets anders'))).toBeNull();
});
it('een uitgeschreven maand', () => {
    expect([leesDatum('10 december 2026'), leesDatum('5 Januari 2027'), leesDatum('31 februari 2027'), leesDatum('10 dezember 2026')]).toEqual(['2026-12-10', '2027-01-05', null, null]);
});
