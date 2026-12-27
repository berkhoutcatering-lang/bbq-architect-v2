/** Een doos wordt nooit meer stil één stuk (tweede bouwvoorstel, 27 december 2026). Verzonnen regels. */
import { describe, expect, it } from 'vitest';
import { DOOS_ONBEKEND, WIJN_ZONDER_REGEL, leesRegel, maakPlan } from './drankketen';
import { factuurkeurder } from './hotel/reviewers';
import { maakUitpaklijst } from './ontvangst/uitpaklijst';

const r = (tekst: string, aantal = 2, prijs = 42, extra: object = {}) => ({ naam: `Proefdrank ${tekst}`, aantal, prijs, btw_pct: 21, ...extra });
const kort = (x: object) => { const l = leesRegel(x); return [l.soort, l.aantalStuks, l.stukprijsExclCents, l.inhoudCl]; };

describe('twee dozen van € 42', () => {
    it.each([
        ['75cl doos van 6 flessen', 75], ['6 x 75cl', 75], ['0,75 liter doos van 6 flessen', 75], ['750 ml doos van 6 flessen', 75], ['6×750 ml', 75],
    ])('%s: 12 flessen à € 7', (tekst, cl) => expect(kort(r(tekst))).toEqual(['drank', 12, 700, cl]));

    it.each([['doos'], ['doos van 12, 6 x 75cl'], ['doos van 12 en 6 x 75cl per laag']])('%s: vragen, nooit 1 stuk', (tekst) => {
        expect(leesRegel(r(tekst))).toMatchObject({ soort: 'drank', aantalStuks: null, stukprijsExclCents: null, stuksPerDoos: null });
    });
    it('alleen de eenheid zegt doos: ook vragen', () => expect(leesRegel(r('33cl blik', 2, 42, { unit: 'doos' })).aantalStuks).toBeNull());
    it('een losse fles blijft een losse fles', () => expect(kort(r('75cl fles', 12, 7))).toEqual(['drank', 12, 700, 75]));
});

describe('bier', () => {
    it('een halve doos 24 x 33 cl is 12 flesjes van € 1,85, geen halve fles van € 44,50', () => {
        expect(kort(r('24 x 33 cl', 0.5, 44.5))).toEqual(['drank', 12, 185, 33]);
        expect(kort(r('Doos 24 x 33 cl', 0.5, 44.5))).toEqual(['drank', 12, 185, 33]);
    });
    it('komt er geen heel aantal uit, dan vragen', () => expect(leesRegel(r('24 x 33 cl', 0.3, 44.5)).aantalStuks).toBeNull());
    it('een fust van 20 liter blijft een fust, 1,5 liter niet', () => {
        expect(leesRegel(r('20 liter')).soort).toBe('fust');
        expect(leesRegel(r('fust 20L')).soort).toBe('fust');
        expect(leesRegel(r('1,5 liter fles')).soort).toBe('drank');
    });
});

describe('het plan en de keurder', () => {
    const keur = (plan: ReturnType<typeof maakPlan>) => factuurkeurder({ plan, verschilCents: 0, voorraadMutaties: 0 });
    it('een onbekende doos: geen prijs, een vraag, en de keurder keurt af ook al klopt het totaal', () => {
        const plan = maakPlan([r('doos')], []);
        expect(plan[0]).toMatchObject({ prijsVoorstelCents: null, let_op: [DOOS_ONBEKEND] });
        expect(keur(plan)).toMatchObject({ goed: false });
        const { regels } = maakUitpaklijst(plan, new Map(), [r('doos')]);
        expect(regels[0]).toMatchObject({ bron_aantal: null, gefactureerd_aantal: null, bron_prijs_cents: null });
    });
    it('wijn krijgt geen voorstel met de biergrens', () => {
        for (const plan of [maakPlan([r('75cl fles', 6, 7)], [], { wijnleverancier: true }), maakPlan([{ ...r(''), naam: 'Primitivo Proef 75cl fles' }], [])]) {
            expect(plan[0]).toMatchObject({ prijsVoorstelCents: null, wijn: true, let_op: [WIJN_ZONDER_REGEL] });
            const { regels } = maakUitpaklijst(plan);
            expect(regels[0].concept).toMatchObject({ type: 'wijn', prijs_voorstel_cents: null });
        }
    });
    it('een voorstel onder de inkoop wordt afgekeurd en heeft een vlag', () => {
        const plan = maakPlan([r('33cl fles', 12, 6)], []);
        expect(keur([{ ...plan[0], prijsVoorstelCents: 500 }]).punten.join()).toMatch(/onder de inkoop/);
        expect((maakUitpaklijst(plan).regels[0].concept.let_op as string[]).join()).toMatch(/onder de inkoop/);
    });
});
