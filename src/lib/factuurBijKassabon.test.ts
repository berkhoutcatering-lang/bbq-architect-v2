import { describe, expect, it } from 'vitest';
import { bonnummersIn, kassabonAftrek, kassabonVragen, koppelKassabonnen, metKassabonnen, perFactuur, type Kassabon } from './factuurBijKassabon';
import { computeBoekhoudChecks, computeBtwAangifte, computeConcentration, computeResultatenrekening, type FactuurMin, type KassaRegel } from './financeAnalytics';
import { btwPerTarief, jaaromzet, jaaromzetTekst } from './jaaromzet';

const regel = (bon: string, omzet: number, btw: number, pct = 9, datum = '2026-11-27'): KassaRegel =>
    ({ datum, btw_pct: pct, omzet, btw, referentie: `toonbank ${bon}`, bron: 'toonbank' });

/* Een pakket van € 121 + € 109 = € 230. Aan de kassa ging alles op 9%, de factuur splitst het goed uit. */
const bon = [regel('T1-000001', 211.01, 18.99)];
const los = (...regels: KassaRegel[]): Kassabon => ({ regels, terug: [] });
const bonnen = new Map([['T1-000001', los(...bon)], ['T1-000002', los(regel('T1-000002', 50, 4.5))], ['T1-000003', los()]]);
/* Een gewone bon van € 109. */
const A = regel('T1-000011', 100, 9);
const terugOp = (dag: string, omzet = -100) => ({ nummer: 'T1-000019', dag, regels: [regel('T1-000019', omzet, omzet * 0.09, 9, dag)] });
const regelMet = (prijs: number, bonnr: string) => ({ qty: 1, prijs, btw: 9, desc: `Factuur bij kassabon ${bonnr}` });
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
    it('een kleine letter t is geen ander nummer', () => {
        expect(bonnummersIn({ items: [{ desc: 'kassabon t1-000001' }] })).toEqual(['T1-000001']);
    });
});

describe('koppelKassabonnen', () => {
    it('weet per tarief wat er al in de kassa staat', () => {
        expect(koppel(factuur(1))[0].kassabon).toEqual({ nummers: ['T1-000001'], dag: '2026-11-27', delen: [{ btw_pct: 9, omzet: 211.01, btw: 18.99 }], vraag: null });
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
        ['een ander bedrag', { items: [{ qty: 1, prijs: 300, btw: 9, desc: 'kassabon T1-000001' }] }, 'de factuur is € 327,00 en kassabon T1-000001 is € 230,00, dus nu telt die verkoop misschien dubbel'],
        ['een bon die niet bestaat', { items: [{ qty: 1, prijs: 100, btw: 9, desc: 'kassabon T1-000009' }] }, 'kassabon T1-000009 bestaat niet, dus nu telt die verkoop misschien dubbel'],
        ['een bon die niet meetelt', { items: [{ qty: 1, prijs: 100, btw: 9, desc: 'kassabon T1-000003' }] }, 'kassabon T1-000003 telt niet mee in de kassa, dus de factuur telt helemaal mee'],
        ['een onleesbaar bonnummer', { items: [{ qty: 1, prijs: 100, btw: 9, desc: 'Factuur bij kassabon T1-0001' }] }, 'er staat geen goed kassabonnummer op (zoals T1-000012), dus nu telt die verkoop misschien dubbel'],
    ])('trekt niets af bij %s, maar vraagt erom', (_naam, extra, vraag) => {
        expect(koppel(factuur(1, extra))[0].kassabon).toMatchObject({ delen: [], vraag });
    });
    it('trekt een kassabon zonder gewoon tarief niet af', () => {
        const uit = koppelKassabonnen([factuur(1)], new Map([['T1-000001', los(regel('T1-000001', 230, 0, 0))]]));
        expect(uit[0].kassabon).toMatchObject({ delen: [], vraag: 'kassabon T1-000001 heeft een regel zonder btw-tarief van 9% of 21%, dus nu telt die verkoop misschien dubbel' });
    });
    it('trekt een kassabon nooit twee keer af', () => {
        const [een, twee] = koppel(factuur(1), factuur(2));
        expect(een.kassabon?.vraag).toBeNull();
        expect(twee.kassabon).toMatchObject({ delen: [], vraag: 'kassabon T1-000001 staat al op factuur F-1, dus nu telt die verkoop misschien dubbel' });
    });
    it('een geannuleerde factuur of een concept houdt de bon niet bezet', () => {
        const [weg, concept, echt] = koppel(factuur(1, { status: 'geannuleerd' }), factuur(2, { status: 'concept' }), factuur(3));
        expect(weg.kassabon).toBeUndefined();
        expect(echt.kassabon?.vraag).toBeNull();
        expect(concept.kassabon?.vraag).toBe('kassabon T1-000001 staat al op factuur F-3, dus na versturen telt die verkoop misschien dubbel');
    });
    it('een fout nummer op een concept zie je al voor het versturen', () => {
        const concept = koppel(factuur(1, { status: 'concept', items: [{ qty: 1, prijs: 300, btw: 9, desc: 'kassabon T1-000001' }] }))[0];
        expect(concept.kassabon?.vraag).toMatch(/€ 327,00.*na versturen/);
    });
    it('de vroegste factuur krijgt de bon, ook als een latere een lager volgnummer heeft', () => {
        const [later, eerder] = koppel(factuur(1, { datum: '2027-01-04' }), factuur(2));
        expect(eerder.kassabon?.vraag).toBeNull();
        expect(later.kassabon).toMatchObject({ delen: [], vraag: expect.stringContaining('staat al op factuur F-2') });
    });
    it.each([[0], [undefined]])('trekt niets af als een factuurregel btw %s heeft: dan mist die btw in de aangifte', (btw) => {
        const [f] = koppelKassabonnen([factuur(1, { items: [{ ...regelMet(109, 'T1-000011'), btw }] })], new Map([['T1-000011', los(A)]]));
        expect(f.kassabon).toMatchObject({ delen: [], vraag: 'de factuur heeft een regel zonder btw van 9% of 21%, dus nu telt die verkoop misschien dubbel' });
        expect(computeBtwAangifte([f], [], jaar, [A]).rubriek_1b).toEqual({ omzet: 100, btw: 9 });
    });
    it('een lege tekstregel zonder btw stoort niet', () => {
        const items = [...pakket, { qty: 0, prijs: 0, btw: 0, desc: 'Bedankt' }];
        expect(koppel(factuur(1, { items }))[0].kassabon?.vraag).toBeNull();
    });
});

describe('een teruggeboekte kassabon', () => {
    const met = (dag: string, omzet?: number) => new Map<string, Kassabon>([['T1-000011', { regels: [A], terug: [terugOp(dag, omzet)] }], ['T1-000019', { regels: terugOp(dag, omzet).regels, terug: [] }]]);
    const gewoon = factuur(1, { items: [regelMet(100, 'T1-000011')] });

    it('vóór de factuur: dan staat er niets meer in de kassa en telt de factuur', () => {
        expect(koppelKassabonnen([gewoon], met('2026-11-28'))[0].kassabon).toMatchObject({ delen: [], vraag: expect.stringContaining('telt niet mee in de kassa') });
    });
    it('ná de factuur: een ingediend kwartaal verandert niet, maar we vragen het wel', () => {
        expect(koppelKassabonnen([gewoon], met('2027-01-05'))[0].kassabon).toMatchObject({ delen: [{ btw_pct: 9, omzet: 100, btw: 9 }], vraag: 'kassabon T1-000011 is na de factuur teruggeboekt, dus kijk of de factuur nog klopt' });
    });
    it('met een creditfactuur bij het retour: samen nul, zonder vraag', () => {
        const credit = factuur(2, { datum: '2027-01-05', items: [regelMet(-100, 'T1-000019')] });
        const f = koppelKassabonnen([gewoon, credit], met('2027-01-05')), regels = [A, ...terugOp('2027-01-05').regels];
        expect(kassabonVragen(f)).toEqual([]);
        expect(jaaromzet(f, regels, 2026).totaal + jaaromzet(f, regels, 2027).totaal).toBe(0);
    });
    it('staan bon en retour allebei op de factuur, dan gaat het retour er één keer af', () => {
        const f = factuur(1, { items: [{ qty: 1, prijs: 80, btw: 9, desc: 'kassabon T1-000011 min retour T1-000019' }] });
        expect(koppelKassabonnen([f], met('2026-11-28', -20))[0].kassabon).toMatchObject({ delen: [{ btw_pct: 9, omzet: 80, btw: 7.2 }], vraag: null });
    });
    it('een creditfactuur op een bon die al op een factuur staat, telt gewoon en is geen vraag', () => {
        const f = koppelKassabonnen([gewoon, factuur(2, { items: [regelMet(-100, 'T1-000011')] })], new Map([['T1-000011', los(A)]]));
        expect(kassabonVragen(f)).toEqual([]);
        expect(jaaromzet(f, [A], 2026).totaal).toBe(0);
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
    it('een bon van vorig jaar maakt een klant dit jaar niet groter dan de hele omzet', () => {
        const januari = koppelKassabonnen([factuur(1, { datum: '2027-01-04', items: [regelMet(100, 'T1-000011')] })], new Map([['T1-000011', los(A)]]));
        expect(computeConcentration(januari, 120)).toMatchObject({ top_client: null, totaal_omzet: 120, warning: false });
    });
    it('past er een factuur niet, dan zegt de jaaromzet dat erbij', () => {
        const mis = koppel(factuur(1, { items: [{ qty: 1, prijs: 300, btw: 9, desc: 'kassabon T1-000001' }] }));
        const zin = 'F-1: de factuur is € 327,00 en kassabon T1-000001 is € 230,00, dus nu telt die verkoop misschien dubbel';
        expect(jaaromzet(mis, bon, 2026).kassabonVragen).toEqual([zin]);
        expect(jaaromzetTekst(jaaromzet(mis, bon, 2026)).join('\n')).toContain(`Let op: ${zin}.`);
        expect(jaaromzet(f, bon, 2026).kassabonVragen).toEqual([]);
    });
    it('klopt de bon niet, dan telt de factuur gewoon helemaal', () => {
        const mis = koppel(factuur(1, { items: [{ qty: 1, prijs: 300, btw: 9, desc: 'kassabon T1-000001' }] }));
        expect(jaaromzet(mis, bon, 2026)).toMatchObject({ totaal: 511.01, facturen: 300, aantalFacturen: 1, bijKassabon: { aantal: 0, omzet: 0 } });
    });
    it('een concept bij een kassabon trekt niets af', () => {
        expect(jaaromzet(koppel(factuur(1, { status: 'concept' })), bon, 2026)).toMatchObject({ totaal: 211.01, facturen: 0, bijKassabon: { aantal: 0, omzet: 0 } });
    });
    it('de chat hoort dat zo’n factuur niet nog eens meetelt', () => {
        expect(jaaromzetTekst(jaaromzet(f, bon, 2026)).join('\n')).toMatch(/factuur die bij zijn kassabon past, telt niet nog eens/i);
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
        expect(kassabonVragen(koppel(factuur(1), anders))).toEqual(['F-2: de factuur is € 327,00 en kassabon T1-000002 is € 54,50, dus nu telt die verkoop misschien dubbel']);
    });
});

describe('controle vóór de aangifte', () => {
    const check = (...f: FactuurMin[]) => computeBoekhoudChecks(koppel(...f), [], jaar).find((c) => c.id === 'factuur_bij_kassabon');
    it('zegt wat er niet dubbel telt', () => {
        expect(check(factuur(1))).toMatchObject({ severity: 'ok', count: 0, detail: '1 factuur hoort bij een kassabon en telt niet nog eens mee' });
    });
    it('waarschuwt als een kassabon niet bij de factuur past', () => {
        const mis = factuur(2, { items: [{ qty: 1, prijs: 300, btw: 9, desc: 'kassabon T1-000001' }] });
        expect(check(mis)).toMatchObject({ severity: 'warning', count: 1, refs: ['F-2'], detail: 'F-2: de factuur is € 327,00 en kassabon T1-000001 is € 230,00, dus nu telt die verkoop misschien dubbel' });
    });
    it('staat er niet als er geen facturen bij een kassabon zijn', () => {
        expect(check(factuur(1, { items: [{ qty: 1, prijs: 1, btw: 9 }] }))).toBeUndefined();
    });
});
