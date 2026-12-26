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
        expect(koppelKassabonnen([gewoon], met('2027-01-05'))[0].kassabon).toMatchObject({ delen: [{ btw_pct: 9, omzet: 100, btw: 9 }], vraag: 'kassabon T1-000011 is na de factuur teruggeboekt met T1-000019. Maak je een creditfactuur, zet dan T1-000019 erop' });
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

    /* Verkoop van 100 met factuur, daarna (deels) terug aan de kassa én een creditfactuur. Staat het retour erop, dan klopt
       het jaar vanzelf. Staat het er niet op, dan raden we niet maar vragen we erom. */
    const credit = (id: number, bedrag: number, tekst: string, datum = '2026-12-10') => factuur(id, { datum, items: [{ qty: 1, prijs: bedrag, btw: 9, desc: tekst }] });
    const gevallen = [['2026-11-28', -100], ['2026-12-01', -100], ['2026-12-10', -100], ['2026-12-10', -20]] as const;
    it.each(['retour T1-000019', 'kassabon T1-000011, retour T1-000019'].flatMap((tekst) => gevallen.map(([dag, om]) => [tekst, dag, om] as const)))('creditfactuur "%s", retour op %s van %d: gaat er één keer af', (tekst, dag, om) => {
        const f = koppelKassabonnen([gewoon, credit(2, om, tekst)], met(dag, om));
        expect(jaaromzet(f, [A, ...terugOp(dag, om).regels], 2026).totaal).toBe(100 + om);
        expect(kassabonVragen(f)).toEqual([]);
    });
    it.each(['credit bij kassabon T1-000011', 'Credit bij factuur F-1'].flatMap((tekst) => gevallen.map(([dag, om]) => [tekst, dag, om] as const)))('creditfactuur "%s", retour op %s van %d: vraagt om het retournummer', (tekst, dag, om) => {
        const f = koppelKassabonnen([gewoon, credit(2, om, tekst)], met(dag, om));
        expect(f[1].kassabon).toMatchObject({ delen: [], vraag: 'kassabon T1-000011 is teruggeboekt met T1-000019. Zet T1-000019 op de creditfactuur die erbij hoort, want nu gaat die verkoop er misschien twee keer af' });
    });
    it('een creditfactuur verandert het kwartaal van de factuur niet, als die het retour al had verrekend', () => {
        const tachtig = factuur(1, { items: [regelMet(80, 'T1-000011')] });
        for (const tekst of ['kassabon T1-000011', 'retour T1-000019']) {
            const f = koppelKassabonnen([tachtig, credit(2, -80, tekst, '2027-01-05')], met('2026-11-28', -20));
            expect(jaaromzet(f, [A, ...terugOp('2026-11-28', -20).regels], 2026)).toMatchObject({ totaal: 80, kassabonVragen: [] });
            expect(jaaromzet(f, [], 2027).totaal).toBe(-80);
        }
    });
    it('is de factuur geannuleerd, dan vindt een creditfactuur op factuurnummer de bon nog', () => {
        const f = koppelKassabonnen([factuur(1, { ...gewoon, status: 'geannuleerd' }), credit(2, -100, 'Credit bij factuur F-1.')], new Map([['T1-000011', los(A)]]));
        expect(kassabonVragen(f)).toEqual(['F-2: kassabon T1-000011 staat niet op een verstuurde factuur, dus nu gaat die verkoop er helemaal af']);
    });
    it('een creditfactuur bij een factuur zonder kassabon blijft zoals hij is', () => {
        const los1 = factuur(1, { items: [{ qty: 1, prijs: 100, btw: 9, desc: 'Buffet' }] }), c = credit(2, -100, 'Credit bij factuur F-1');
        expect(koppelKassabonnen([los1, c], new Map())[1]).toBe(c);
    });
    it('past de factuur niet bij de bon, dan is een creditfactuur op die bon geen vraag', () => {
        const f = koppelKassabonnen([factuur(1, { items: [regelMet(150, 'T1-000011')] }), credit(2, -150, 'kassabon T1-000011')], new Map([['T1-000011', los(A)]]));
        expect(kassabonVragen(f)).toEqual([expect.stringMatching(/^F-1: /)]);
    });
    it('twee creditfacturen op één retour: de tweede is een vraag', () => {
        const f = koppelKassabonnen([gewoon, credit(2, -100, 'retour T1-000019'), credit(3, -100, 'retour T1-000019')], met('2026-12-10'));
        expect(kassabonVragen(f)).toEqual(['F-3: kassabon T1-000019 staat al op factuur F-2, dus nu gaat die verkoop er misschien twee keer af']);
    });
    it('een creditfactuur op een bon zonder verstuurde factuur haalt de kassaverkoop weg: vraag', () => {
        const f = koppelKassabonnen([factuur(1, { ...gewoon, status: 'geannuleerd' }), credit(2, -100, 'kassabon T1-000011')], new Map([['T1-000011', los(A)]]));
        expect(kassabonVragen(f)).toEqual(['F-2: kassabon T1-000011 staat niet op een verstuurde factuur, dus nu gaat die verkoop er helemaal af']);
    });
    it('een creditfactuur die niet bij het retour past, is een vraag', () => {
        const f = koppelKassabonnen([gewoon, credit(2, -50, 'retour T1-000019')], met('2026-12-10'));
        expect(kassabonVragen(f)).toEqual([expect.stringMatching(/^F-2: de factuur is .*54,50 en kassabon T1-000019 is .*109,00, dus nu gaat die verkoop er misschien twee keer af$/)]);
    });
    it('de klant is na retour en creditfactuur niet groter dan de hele omzet', () => {
        const f = koppelKassabonnen([gewoon, credit(2, -100, 'retour T1-000019')], met('2026-12-10'));
        expect(computeConcentration(f, 50)).toMatchObject({ top_client: null, totaal_omzet: 50, warning: false });
    });
});

describe('gevallen waarin aftrekken fout zou zijn', () => {
    const een = new Map([['T1-000011', los(A)]]);
    const buffet = (aftrek: number, op: string, bij = '') => factuur(1, { items: [{ qty: 1, prijs: 200, btw: 9, desc: `Buffet ${bij}` }, { qty: 1, prijs: -aftrek, btw: 9, desc: op }] });
    it('een aanbetaling aan de kassa die al van de factuur af is, gaat er niet nog eens af', () => {
        const f = koppelKassabonnen([buffet(100, 'Af: betaald, kassabon T1-000011')], een);
        expect(jaaromzet(f, [A], 2026).totaal).toBe(200);
        expect(kassabonVragen(f)).toEqual([]);
    });
    it('aanbetaling en rest allebei aan de kassa: samen de hele verkoop', () => {
        const rest = regel('T1-000012', 100, 9), twee = new Map([...een, ['T1-000012', los(rest)]]);
        const f = koppelKassabonnen([buffet(100, 'Af: kassabon T1-000011', 'kassabon T1-000012')], twee);
        expect(f[0].kassabon).toMatchObject({ nummers: ['T1-000012'], vraag: null });
        expect(jaaromzet(f, [A, rest], 2026).totaal).toBe(200);
    });
    it('aanbetaling met een eigen factuur, daarna de eindfactuur: samen de hele verkoop', () => {
        const eind = { ...buffet(100, 'Af: aanbetaling, kassabon T1-000011'), id: 2, nummer: 'F-2', datum: '2026-12-20' };
        const f = koppelKassabonnen([factuur(1, { items: [regelMet(100, 'T1-000011')] }), eind], een);
        expect(kassabonVragen(f)).toEqual([]);
        expect(jaaromzet(f, [A], 2026).totaal).toBe(200);
    });
    it('gaat er een ander bedrag af dan op de bon staat, dan vragen we het', () => {
        const f = koppelKassabonnen([buffet(60, 'Af: betaald, kassabon T1-000011')], een);
        expect(f[0].kassabon).toMatchObject({ delen: [], vraag: 'kassabon T1-000011 is € 109,00 en daarvan gaat € 65,40 van de factuur af, dus de factuur telt helemaal mee' });
    });
    it('staat het bonnummer niet bij de aftrekregel maar past het bedrag precies, dan vragen we het', () => {
        const f = koppelKassabonnen([buffet(100, 'Af: aanbetaling', 'kassabon T1-000011')], een);
        expect(f[0].kassabon).toMatchObject({ delen: [], vraag: 'er gaat al € 109,00 van de factuur af, precies kassabon T1-000011. Zet dat nummer bij de aftrekregel als dat de aanbetaling is, want nu telt de factuur helemaal mee' });
        expect(jaaromzet(f, [A], 2026).totaal).toBe(200);
    });
    it('ook met een korting ernaast ziet hij de aanbetaling van precies de helft', () => {
        const items = [{ qty: 1, prijs: 210, btw: 9, desc: 'Buffet, aanbetaald kassabon T1-000011' }, { qty: 1, prijs: -10, btw: 9, desc: 'Korting' }, { qty: 1, prijs: -100, btw: 9, desc: 'Af: aanbetaling' }];
        const f = koppelKassabonnen([factuur(1, { items })], een);
        expect(f[0].kassabon).toMatchObject({ delen: [], vraag: expect.stringContaining('er gaat al € 109,00 van de factuur af') });
        expect(jaaromzet(f, [A], 2026).totaal).toBe(200);
    });
    it.each([['aanbetaling', 200, 'Af: betaald, kassabon T1-000011'], ['creditfactuur', 0, 'Credit bij kassabon T1-000011']])('vraagt het als bij een %s het btw-tarief mist', (_wat, heel, desc) => {
        const f = koppelKassabonnen([factuur(1, { items: [{ qty: 1, prijs: heel, btw: 9, desc: 'Buffet' }, { qty: 1, prijs: -109, btw: 0, desc }] })], een);
        expect(f[0].kassabon).toMatchObject({ delen: [], vraag: expect.stringContaining('de factuur heeft een regel zonder btw van 9% of 21%') });
    });
    it('dezelfde aanbetaling van twee facturen af: de tweede is een vraag', () => {
        const f = koppelKassabonnen([buffet(100, 'Af: kassabon T1-000011'), { ...buffet(100, 'Af: kassabon T1-000011'), id: 2, nummer: 'F-2' }], een);
        expect(kassabonVragen(f)).toEqual(['F-2: kassabon T1-000011 is al van factuur F-1 af, dus nu gaat die aanbetaling er misschien twee keer af']);
    });
    it.each(['Credit bij factuur F-1', 'Credit bij factuur "#F-1"', 'kassabon T1-000011', 'retour T1-000019'])('aanbetaling terug aan de kassa en de rest gecrediteerd met "%s": het jaar klopt, met een vraag', (desc) => {
        const terug = terugOp('2026-12-20'), bonnen2 = new Map<string, Kassabon>([['T1-000011', { regels: [A], terug: [terug] }], ['T1-000019', { regels: terug.regels, terug: [] }]]);
        const f = koppelKassabonnen([buffet(100, 'Af: kassabon T1-000011'), factuur(2, { datum: '2026-12-20', items: [{ qty: 1, prijs: -100, btw: 9, desc }] })], bonnen2);
        expect(jaaromzet(f, [A, ...terug.regels], 2026).totaal).toBe(0);
        expect(kassabonVragen(f)).toEqual(['F-2: kassabon T1-000011 was een aanbetaling en is teruggeboekt met T1-000019. Kijk of deze creditfactuur alleen over de rest gaat, want anders gaat de aanbetaling er nu twee keer af']);
    });
    it('een korting op dezelfde factuur stoort niet', () => {
        const f = koppelKassabonnen([factuur(1, { items: [regelMet(110, 'T1-000011'), regelMet(-10, 'T1-000011')] })], een);
        expect(f[0].kassabon).toMatchObject({ vraag: null, delen: [{ omzet: 100 }] });
    });
    it('is de kassabon van een later kwartaal, dan zegt hij dat het bedrag verschuift', () => {
        const f = koppelKassabonnen([factuur(1, { datum: '2026-09-20', items: [regelMet(100, 'T1-000011')] })], een);
        expect(f[0].kassabon).toMatchObject({ delen: [{ omzet: 100 }], vraag: 'kassabon T1-000011 is van een later kwartaal dan de factuur, dus dit telt pas in dat kwartaal mee' });
    });
    it('telt één van twee bonnen niet mee, dan telt de andere misschien dubbel', () => {
        const f = koppel(factuur(1, { items: [{ qty: 1, prijs: 100, btw: 9, desc: 'kassabonnen T1-000002 en T1-000003' }] }));
        expect(f[0].kassabon?.vraag).toBe('kassabon T1-000003 telt niet mee in de kassa, dus nu telt die verkoop misschien dubbel');
    });
    it('een concept telt pas na versturen', () => {
        const f = koppel(factuur(1, { status: 'concept', items: [regelMet(100, 'T1-000003')] }));
        expect(f[0].kassabon?.vraag).toBe('kassabon T1-000003 telt niet mee in de kassa, dus de factuur telt na versturen helemaal mee');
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
