import { describe, expect, it } from 'vitest';
import { bonnummersIn, kassabonAftrek, kassabonVragen, koppelKassabonnen, metKassabonnen, perFactuur } from './factuurBijKassabon';
import { computeBoekhoudChecks, computeBtwAangifte, computeConcentration, computeResultatenrekening, type FactuurMin, type KassaRegel } from './financeAnalytics';
import { btwPerTarief, jaaromzet, jaaromzetTekst } from './jaaromzet';

const regel = (bon: string, omzet: number, btw: number, pct = 9, datum = '2026-11-27'): KassaRegel =>
    ({ datum, btw_pct: pct, omzet, btw, referentie: `toonbank ${bon}`, bron: 'toonbank' });

/* Een pakket van € 121 + € 109 = € 230. Aan de kassa ging alles op 9%, de factuur splitst het goed uit. */
const bon = [regel('T1-000001', 211.01, 18.99)];
const bonnen = new Map([['T1-000001', bon], ['T1-000002', [regel('T1-000002', 50, 4.5)]], ['T1-000003', []]]);
const pakket = [
    { qty: 1, prijs: 100, btw: 21, desc: 'Bierdeel. Factuur bij kassabon T1-000001 van 27-11-2026' },
    { qty: 1, prijs: 100, btw: 9, desc: 'Notendeel. Factuur bij kassabon T1-000001' },
];
const factuur = (id: number, extra: Partial<FactuurMin> = {}): FactuurMin =>
    ({ id, nummer: `F-${id}`, client_naam: 'Testklant', datum: '2026-12-01', status: 'betaald', items: pakket, ...extra });
const koppel = (...f: FactuurMin[]) => koppelKassabonnen(f, bonnen);
const jaar = { year: 2026, quarter: 4 as const, start_date: '2026-01-01', end_date: '2026-12-31', deadline: '2027-01-31', days_until_deadline: 0, is_open: true };

describe('bonnummersIn', () => {
    it('leest elk kassabonnummer één keer uit de factuurregels', () => {
        expect(bonnummersIn(factuur(1))).toEqual(['T1-000001']);
        expect(bonnummersIn({ items: [{ omschrijving: 'Kassabonnen T1-000001 en T3-0000123' } as object] })).toEqual(['T1-000001', 'T3-0000123']);
    });
    it('ziet niets in gewone tekst of een lege factuur', () => {
        expect(bonnummersIn({ items: [{ desc: 'Tafel T1-12, offerte OT1-000001' }] })).toEqual([]);
        expect(bonnummersIn({ items: null })).toEqual([]);
    });
});

describe('koppelKassabonnen', () => {
    it('weet per tarief wat er al in de kassa staat', () => {
        expect(koppel(factuur(1))[0].kassabon).toEqual({ nummers: ['T1-000001'], delen: [{ btw_pct: 9, omzet: 211.01, btw: 18.99 }], vraag: null });
    });
    it('laat een factuur zonder kassabon met rust', () => {
        const f = factuur(1, { items: [{ qty: 1, prijs: 10, btw: 9 }] });
        expect(koppel(f)[0]).toBe(f);
    });
    it('telt meerdere kassabonnen op één factuur samen', () => {
        const items = [...pakket, { qty: 1, prijs: 50, btw: 9, desc: 'kassabon T1-000002' }];
        expect(koppel(factuur(1, { items }))[0].kassabon).toMatchObject({ nummers: ['T1-000001', 'T1-000002'], delen: [{ btw_pct: 9, omzet: 261.01, btw: 23.49 }], vraag: null });
    });
    it('een prijs die op de cent is afgerond, klopt ook', () => {
        const items = [{ qty: 10, prijs: 21.1, btw: 9, desc: 'kassabon T1-000001' }];
        expect(koppel(factuur(1, { items }))[0].kassabon?.vraag).toBeNull();
    });
    it.each([
        ['een ander bedrag', { items: [{ qty: 1, prijs: 300, btw: 9, desc: 'kassabon T1-000001' }] }, 'de factuur is € 327,00 en kassabon T1-000001 is € 230,00'],
        ['een bon die niet bestaat', { items: [{ qty: 1, prijs: 100, btw: 9, desc: 'kassabon T1-000009' }] }, 'kassabon T1-000009 bestaat niet'],
        ['een bon die niet meetelt', { items: [{ qty: 1, prijs: 100, btw: 9, desc: 'kassabon T1-000003' }] }, 'kassabon T1-000003 telt niet mee in de kassa'],
    ])('trekt niets af bij %s, maar vraagt erom', (_naam, extra, vraag) => {
        expect(koppel(factuur(1, extra))[0].kassabon).toMatchObject({ delen: [], vraag });
    });
    it('trekt een kassabon zonder gewoon tarief niet af', () => {
        const uit = koppelKassabonnen([factuur(1)], new Map([['T1-000001', [regel('T1-000001', 230, 0, 0)]]]));
        expect(uit[0].kassabon).toMatchObject({ delen: [], vraag: 'kassabon T1-000001 heeft een regel zonder btw-tarief van 9% of 21%' });
    });
    it('trekt een kassabon nooit twee keer af', () => {
        const [een, twee] = koppel(factuur(1), factuur(2));
        expect(een.kassabon?.vraag).toBeNull();
        expect(twee.kassabon).toMatchObject({ delen: [], vraag: 'kassabon T1-000001 staat al op factuur F-1' });
    });
    it('een geannuleerde factuur of een concept houdt de bon niet bezet', () => {
        const [weg, concept, echt] = koppel(factuur(1, { status: 'geannuleerd' }), factuur(2, { status: 'concept' }), factuur(3));
        expect(weg.kassabon).toBeUndefined();
        expect(echt.kassabon?.vraag).toBeNull();
        expect(concept.kassabon?.vraag).toBe('kassabon T1-000001 staat al op factuur F-3');
    });
    it('een fout nummer op een concept zie je al voor het versturen', () => {
        const concept = koppel(factuur(1, { status: 'concept', items: [{ qty: 1, prijs: 300, btw: 9, desc: 'kassabon T1-000001' }] }))[0];
        expect(concept.kassabon?.vraag).toMatch(/€ 327,00/);
    });
});

describe('heen en weer naar de browser', () => {
    it('zet dezelfde koppeling terug op facturen die de browser zelf ophaalde', () => {
        const kaal = [factuur(1), factuur(2, { items: [] })], gekoppeld = koppelKassabonnen(kaal, bonnen);
        expect(metKassabonnen(kaal, perFactuur(gekoppeld))).toEqual(gekoppeld);
    });
});

describe('een factuur bij een kassabon telt niet dubbel', () => {
    const f = koppel(factuur(1));

    it('in de jaaromzet: samen één keer, met de btw-verdeling van de factuur', () => {
        const j = jaaromzet(f, bon, 2026);
        expect(j).toMatchObject({ totaal: 200, kassa: 211.01, facturen: -11.01, aantalFacturen: 0, bijKassabon: { aantal: 1, omzet: 211.01 } });
    });
    it('in de btw-aangifte: het bedrag van de factuur, niet dat plus de bon', () => {
        const r = computeBtwAangifte(f, [], jaar, bon);
        expect(r.rubriek_1a).toEqual({ omzet: 100, btw: 21 });
        expect(r.rubriek_1b).toEqual({ omzet: 100, btw: 9 });
        expect(r.kassa.omzet_laag).toBe(211.01);
    });
    it('staat de bon in een vorig kwartaal, dan telt alleen nog het verschil', () => {
        const r = computeBtwAangifte(koppel(factuur(1, { datum: '2027-01-04' })), [], { ...jaar, start_date: '2027-01-01', end_date: '2027-03-31' }, []);
        expect(r.rubriek_1a.btw + r.rubriek_1b.btw).toBeCloseTo(30 - 18.99, 2);
        expect(r.rubriek_1a.omzet + r.rubriek_1b.omzet).toBeCloseTo(200 - 211.01, 2);
    });
    it('jaaromzet, btw per tarief en aangifte geven hetzelfde', () => {
        const r = computeBtwAangifte(f, [], jaar, bon), t = btwPerTarief(f, bon, 2026);
        expect(t).toEqual([{ pct: 21, netto: 100, btw: 21 }, { pct: 9, netto: 100, btw: 9 }]);
        expect(jaaromzet(f, bon, 2026).totaal).toBe(r.rubriek_1a.omzet + r.rubriek_1b.omzet);
        expect(computeResultatenrekening(f, [], 2026, bon).omzet).toBe(200);
    });
    it('de klant houdt zijn hele bedrag, het totaal waar je tegen afzet telt één keer', () => {
        expect(computeConcentration(f, 211.01)).toMatchObject({ top_client_omzet: 200, totaal_omzet: 200, top_client_pct: 100 });
    });
    it('klopt de bon niet, dan telt de factuur gewoon helemaal', () => {
        const mis = koppel(factuur(1, { items: [{ qty: 1, prijs: 300, btw: 9, desc: 'kassabon T1-000001' }] }));
        expect(jaaromzet(mis, bon, 2026)).toMatchObject({ totaal: 511.01, facturen: 300, aantalFacturen: 1, bijKassabon: { aantal: 0, omzet: 0 } });
    });
    it('een concept bij een kassabon trekt niets af', () => {
        expect(jaaromzet(koppel(factuur(1, { status: 'concept' })), bon, 2026)).toMatchObject({ totaal: 211.01, facturen: 0, bijKassabon: { aantal: 0, omzet: 0 } });
    });
    it('de chat hoort dat zo’n factuur niet nog eens meetelt', () => {
        expect(jaaromzetTekst(jaaromzet(f, bon, 2026)).join('\n')).toMatch(/factuur bij een kassabon telt niet nog eens/i);
    });
});

describe('voor het boekhouderspakket', () => {
    it('één aftrekregel per factuur bij een kassabon, zodat het totaal klopt met de aangifte', () => {
        const anders = factuur(2, { items: [{ qty: 1, prijs: 300, btw: 9, desc: 'kassabon T1-000002' }] });
        expect(kassabonAftrek(koppel(factuur(1), anders, factuur(3, { status: 'concept' })))).toEqual([
            { datum: '2026-12-01', nummer: 'F-1', client_naam: 'Testklant', kassabon: 'T1-000001', netto: -211.01, btw9: -18.99, btw21: 0, totaal: -230 },
        ]);
    });
    it('noemt de facturen die niet passen', () => {
        const anders = factuur(2, { items: [{ qty: 1, prijs: 300, btw: 9, desc: 'kassabon T1-000002' }] });
        expect(kassabonVragen(koppel(factuur(1), anders))).toEqual(['F-2: de factuur is € 327,00 en kassabon T1-000002 is € 54,50']);
    });
});

describe('controle vóór de aangifte', () => {
    const check = (...f: FactuurMin[]) => computeBoekhoudChecks(koppel(...f), [], jaar).find((c) => c.id === 'factuur_bij_kassabon');
    it('zegt wat er niet dubbel telt', () => {
        expect(check(factuur(1))).toMatchObject({ severity: 'ok', count: 0, detail: '1 factuur hoort bij een kassabon en telt niet nog eens mee' });
    });
    it('waarschuwt als een kassabon niet bij de factuur past', () => {
        const mis = factuur(2, { items: [{ qty: 1, prijs: 300, btw: 9, desc: 'kassabon T1-000001' }] });
        expect(check(mis)).toMatchObject({ severity: 'warning', count: 1, refs: ['F-2'], detail: 'F-2: de factuur is € 327,00 en kassabon T1-000001 is € 230,00. Zo’n factuur telt na versturen helemaal mee, misschien dubbel met de kassa' });
    });
    it('staat er niet als er geen facturen bij een kassabon zijn', () => {
        expect(check(factuur(1, { items: [{ qty: 1, prijs: 1, btw: 9 }] }))).toBeUndefined();
    });
});
