/** Eén vraag per ontbrekend gegeven. Alles verzonnen. */
import { describe, expect, it } from 'vitest';
import type { Factuurregel, Lezing } from './lees';
import { leesBedrag, vraagjes, vulIn } from './navraag';

const r = (nr: number, o: Partial<Factuurregel> = {}): Factuurregel => ({ nr, omschrijving: 'Testblond', leverancierscode: null, aantal: 2, eenheid: 'doos', inhoud: 24, prijsCents: 5000, regeltotaalCents: 10000, btwPct: 21, vindplaats: null, ...o });
const l = (o: Partial<Lezing> = {}, kop: Partial<Lezing['kop']> = {}): Lezing => ({ herkomst: 'ai', verdacht: [], nietGevonden: [], regels: [r(1)], ...o,
    kop: { factuurnummer: 'VF-1', datum: null, valuta: null, leverancierNaam: null, btwNummer: null, kvk: null, iban: null, orderref: null, totaalExclCents: 10000, totaalInclCents: 12100, btwCents: [{ pct: 21, cents: 2100 }], ...kop } });

it('leesBedrag: Nederlandse schrijfwijze, en verder niets', () => {
    expect(['12,50', '€ 1.027,02', '12', '12.50', '-3,90', '0'].map(leesBedrag)).toEqual([1250, 102702, 1200, 1250, -390, 0]);
    expect(['', 'x', '1,234', '12,5,0', '1.02.7', '12 euro'].map(leesBedrag)).toEqual([null, null, null, null, null, null]);
});
describe('vraagjes', () => {
    it('vraagt niets als er niets mist', () => { expect(vraagjes(l())).toEqual([]); });
    it('vraagt precies wat mist, en bij vracht niet naar aantal of prijs', () => {
        const x = l({ regels: [r(1, { prijsCents: null }), r(2, { bijkomend: true, aantal: null, prijsCents: null })] }, { totaalInclCents: null });
        expect(vraagjes(x).map((v) => v.veld)).toEqual(['regel1.prijsCents', 'kop.totaalInclCents']);
    });
    it('is de btw niet bewezen, dan vraagt hij het bedrag per tarief', () => {
        expect(vraagjes(l({ btwOnbewezen: true, regels: [r(1), r(2, { btwPct: 9 })] }, { btwCents: [] })).map((v) => v.veld)).toEqual(['btw.9', 'btw.21']);
    });
});
describe('vulIn', () => {
    it('een goed antwoord laat de factuur sluiten', () => {
        const u = vulIn(l({ regels: [r(1, { prijsCents: null })] }), [{ veld: 'regel1.prijsCents', waarde: '50,00' }], 'u');
        expect(u).toMatchObject({ natelling: { sluit: true }, correcties: [{ veld: 'regel1.prijsCents', nieuw: 5000, wie: 'u' }] });
    });
    it('een verkeerd antwoord laat hem niet sluiten', () => {
        expect(vulIn(l({ regels: [r(1, { prijsCents: null })] }), [{ veld: 'regel1.prijsCents', waarde: '5,00' }], 'u')).toMatchObject({ natelling: { sluit: false } });
    });
    it('btw: pas bewezen als elk tarief er staat', () => {
        const x = l({ btwOnbewezen: true, regels: [r(1), r(2, { btwPct: 9 })] }, { btwCents: [], totaalExclCents: 20000, totaalInclCents: 23000 });
        const half = vulIn(x, [{ veld: 'btw.21', waarde: '21' }], 'u');
        expect(half).toMatchObject({ natelling: { sluit: false }, lezing: { btwOnbewezen: true } });
        const heel = vulIn((half as { lezing: Lezing }).lezing, [{ veld: 'btw.21', waarde: '21' }, { veld: 'btw.9', waarde: '9,00' }], 'u');
        expect(heel).toMatchObject({ natelling: { sluit: true } });
    });
    it('onleesbaar, leeg, of een veld dat niet gevraagd is: er verandert niets', () => {
        const x = l({ regels: [r(1, { prijsCents: null })] });
        for (const a of [[{ veld: 'regel1.prijsCents', waarde: 'vijf' }], [{ veld: 'regel1.prijsCents', waarde: ' ' }], [{ veld: 'kop.totaalExclCents', waarde: '1,00' }], []]) expect(vulIn(x, a, 'u')).toHaveProperty('fout');
        expect(vulIn(l({ regels: [r(1, { btwPct: null })] }), [{ veld: 'regel1.btwPct', waarde: '6' }], 'u')).toEqual({ fout: expect.stringContaining('0, 9 of 21') });
    });
});
