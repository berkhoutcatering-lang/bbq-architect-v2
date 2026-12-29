/** Een doos wordt nooit meer stil één stuk (tweede bouwvoorstel, 27 december 2026). Verzonnen regels. */
import { describe, expect, it } from 'vitest';
import { DOOS_ONBEKEND, WIJN_ZONDER_REGEL, leesRegel, maakPlan } from './drankketen';
import { factuurkeurder } from './hotel/reviewers';
import { maakUitpaklijst } from './ontvangst/uitpaklijst';

const r = (tekst: string, aantal = 2, prijs = 42, extra: object = {}) => ({ naam: `Proefdrank ${tekst}`, aantal, prijs, btw_pct: 21, ...extra });
const kort = (x: object) => { const l = leesRegel(x); return [l.soort, l.aantalStuks, l.stukprijsExclCents, l.inhoudCl]; };

describe('twee dozen van € 42', () => {
    it.each([
        ['75cl doos van 6 flessen', 75], ['doos 6 x 75cl', 75], ['0,75 liter doos van 6 flessen', 75], ['750 ml doos van 6 flessen', 75], ['krat 6×750 ml', 75],
    ])('%s: 12 flessen à € 7', (tekst, cl) => expect(kort(r(tekst))).toEqual(['drank', 12, 700, cl]));

    it.each([['doos'], ['doos van 12, 6 x 75cl'], ['doos van 12 en 6 x 75cl per laag']])('%s: vragen, nooit 1 stuk', (tekst) => {
        expect(leesRegel(r(tekst))).toMatchObject({ soort: 'drank', aantalStuks: null, stukprijsExclCents: null, stuksPerDoos: null });
    });
    it('alleen de eenheid zegt doos: ook vragen', () => expect(leesRegel(r('33cl blik', 2, 42, { unit: 'doos' })).aantalStuks).toBeNull());
    it.each([
        ['doos van 24 33cl blikken', 24, 33], ['doos van 6 x 75cl', 6, 75], ['pak van 6 blikken', 6, null],
    ])('%s: %i stuks per doos', (tekst, n, cl) => expect(leesRegel(r(tekst))).toMatchObject({ naam: 'Proefdrank', stuksPerDoos: n, aantalStuks: 2 * n, inhoudCl: cl }));
    it.each([['doos van 75cl'], ['doos van 75 cl'], ['4 x 6 x 33cl'], ['4 x 6 x 0,33 liter']])('%s: hoeveel erin zit staat er niet', (tekst) => {
        expect(leesRegel(r(tekst))).toMatchObject({ stuksPerDoos: null, aantalStuks: null, stukprijsExclCents: null });
    });
    it.each([['flessen', '24x33cl', 48, 1.85, 185], ['Fles', '6 x 75cl', 12, 7, 700], ['blikken', 'doos van 24 blikken', 48, 1.85, 185], ['flesjes', '24 x 33cl', 24, 1.5, 150]])('per %s gerekend is één stuk, ook met %s in de naam', (unit, tekst, aantal, prijs, cents) => {
        expect(leesRegel(r(tekst, aantal, prijs, { unit }))).toMatchObject({ aantalStuks: aantal, stukprijsExclCents: cents });
    });
    it('stuks met 24x33cl: een doos als de prijs dat zegt, anders vragen', () => {
        expect(leesRegel(r('24x33cl', 48, 1.85, { unit: 'stuks' }))).toMatchObject({ stuksPerDoos: null, aantalStuks: null, stukprijsExclCents: null });
        expect(leesRegel(r('24x33cl', 2, 44.4, { unit: 'stuks' }))).toMatchObject({ aantalStuks: 48, stukprijsExclCents: 185 });
        expect(leesRegel(r('doos 24x33cl', 2, 12, { unit: 'stuks' }))).toMatchObject({ aantalStuks: 48, stukprijsExclCents: 50 });
    });
    it.each([[7], [12.5], [24], [42]])('stuks met 6 x 75cl à € %s: een fles of een doos, dus vragen', (prijs) => {
        expect(leesRegel(r('6 x 75cl', 12, prijs, { unit: 'stuks' }))).toMatchObject({ stuksPerDoos: null, aantalStuks: null, stukprijsExclCents: null });
        expect(leesRegel(r('doos 6 x 75cl', 2, 42, { unit: 'stuks' }))).toMatchObject({ aantalStuks: 12, stukprijsExclCents: 700 });
    });
    it.each([['6 x 1,5L', 2, 9.9, 9], ['6 x 75cl', 12, 4.5, 9], ['6 x 33cl', 24, 1.9, 21], ['4 x 44cl', 12, 3.2, 21], ['12 x 33cl', 12, 3.9, 21]])('stuks met %s kan een fles of een doos zijn: vragen', (tekst, aantal, prijs, btw_pct) => {
        expect(leesRegel(r(tekst, aantal, prijs, { unit: 'stuks', btw_pct })).aantalStuks).toBeNull();
    });
    it.each([['ds'], ['krt'], ['pak'], ['collo'], ['VE'], ['6-pack']])('de eenheid %s is een verpakking: vragen', (unit) => expect(leesRegel(r('33cl', 2, 42, { unit })).aantalStuks).toBeNull());
    it.each([['24/33cl'], ['33cl x 24'], ['33cl (24 stuks)'], ['33cl 6-pack'], ['24 pack'], ['33cl (24)'], ['33cl pack van 6'], ['33cl 6 flessen'], ['33cl blik (4 blikjes)'], ['kist 6 flessen'], ['kist van 6']])('%s: nooit stil één stuk', (tekst) => expect(leesRegel(r(tekst, 2, 42, { unit: 'stuks' })).stuksPerDoos).not.toBe(1));
    it.each([
        ['Doos 24 x 33cl', 48, 1.85, 21], ['Tray 24 x 33cl', 48, 0.6, 9], ['33cl krat 24 flessen', 48, 1.1, 21], ['doos 6 x 75cl', 12, 7, 21],
        ['6 x 50cl', 12, 22, 21], ['12 x 37,5cl', 12, 16, 21], ['12 x 33cl', 12, 12.5, 21], ['cadeaupakket 4 x 33cl + glas', 6, 13.5, 21],
    ])('de prijs kan bij één fles horen: %s, %d à %d', (tekst, aantal, prijs, btw_pct) => {
        for (const unit of ['stuks', 'st.', 'stk', '']) expect(leesRegel(r(tekst, aantal, prijs, { unit, btw_pct })).aantalStuks).toBeNull();
    });
    it('per fles gerekend, maar de prijs van een doos: vragen', () => {
        expect(leesRegel(r('75cl doos van 6 flessen', 2, 42, { unit: 'fles' })).aantalStuks).toBeNull();
        expect(leesRegel(r('75cl doos van 6 flessen', 12, 7, { unit: 'fl.' })).aantalStuks).toBe(12);
    });
    it('een bag-in-box of partyvat van 5L is geen fust', () => {
        for (const t of ['bag in box 5L', 'partyvat 5L']) expect(leesRegel(r(t, 4, 18))).toMatchObject({ soort: 'drank', aantalStuks: 4 });
        expect(leesRegel(r('keykeg 20L', 1, 90)).soort).toBe('fust');
    });
    it('een biernaam met Dozen of Kist houdt zijn naam', () => {
        expect(leesRegel({ ...r('', 24, 1.9), naam: 'Dirty Dozen (IPA 7%) 33cl blik' })).toMatchObject({ naam: 'Dirty Dozen', aantalStuks: 24 });
        expect(leesRegel({ ...r('', 24, 1.9), naam: 'De Kist Blond 33cl' })).toMatchObject({ naam: 'De Kist Blond', aantalStuks: 24 });
    });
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
        expect(leesRegel(r('20 l.')).soort).toBe('fust');
    });
    it.each([["2022 L'Escale 75cl", 75], ['2022 L’Escale', null], ['2023 L. Moreau 75cl', 75], ['2023 L Moreau', null], ["50 L'Or 750 ml", 75]])('een jaartal met een L erachter is geen fust: %s', (tekst, cl) => {
        expect(leesRegel(r(tekst, 6, 7))).toMatchObject({ soort: 'drank', aantalStuks: 6, inhoudCl: cl });
    });
});

describe('het plan en de keurder', () => {
    const keur = (plan: ReturnType<typeof maakPlan>) => factuurkeurder({ plan, verschilCents: 0, voorraadMutaties: 0 });
    it('een onbekende doos: geen prijs, een vraag, en de keurder keurt af ook al klopt het totaal', () => {
        const plan = maakPlan([r('doos')], []);
        expect(plan[0]).toMatchObject({ prijsVoorstelCents: null, let_op: [DOOS_ONBEKEND] });
        expect(keur(plan)).toMatchObject({ goed: false });
        const { regels } = maakUitpaklijst(plan, new Map(), [r('doos')]);
        expect(regels[0]).toMatchObject({ bron_aantal: 2, bron_eenheid: 'doos', omrekening: null, gefactureerd_aantal: null, bron_prijs_cents: null });
    });
    it('zegt het papier stuks en geen doos, dan maakt de lijst er geen doos van', () => {
        const items = [r('24x33cl', 48, 1.85, { unit: 'stuks' })];
        expect(maakUitpaklijst(maakPlan(items, []), new Map(), items).regels[0]).toMatchObject({ bron_aantal: 48, bron_eenheid: null, omrekening: null, gefactureerd_aantal: null, bron_prijs_cents: null });
    });
    it('een leeg aantal op papier blijft leeg, nooit nul', () => {
        const items = [{ ...r('doos'), aantal: '' }];
        expect(maakUitpaklijst(maakPlan(items, []), new Map(), items).regels[0]).toMatchObject({ bron_aantal: null, bron_eenheid: 'doos' });
    });
    it('is de doos bekend, dan staan er stuks', () => {
        const items = [r('doos van 6 flessen 75cl')];
        expect(maakUitpaklijst(maakPlan(items, []), new Map(), items).regels[0]).toMatchObject({ bron_aantal: 12, bron_eenheid: 'stuk', omrekening: 1, gefactureerd_aantal: 12, bron_prijs_cents: 700 });
    });
    it.each([['Duchesse de Bourgogne 33cl fles'], ['Duchesse de Bourgogne 75cl fles'], ['Bourgogne des Flandres'], ['Chardonnay Barrel Saison (Saison 7%) 33cl blik'], ['Merlot Sour (Sour 6%) 75cl fles'], ['Pinot Noir Proef 44cl'], ['Riesling Proef blik']])('een bier met een wijnwoord blijft bier: %s', (naam) => {
        const [p] = maakPlan([{ ...r('', 24, 1.85), naam }], []);
        expect(p.wijn).toBeUndefined();
        expect(p.prijsVoorstelCents).not.toBeNull();
        expect(maakPlan([{ ...r('', 24, 1.85), naam }], [], { wijnleverancier: true })[0].wijn).toBe(true);
    });
    it('Bourgogne zonder iets van bier blijft wijn', () => expect(maakPlan([{ ...r('', 6, 7), naam: 'Bourgogne Proef 2022 (rood 13%) 75cl fles' }], [])[0].wijn).toBe(true));
    it.each([['Primitivo Proef 37,5cl fles'], ['Prosecco Proef 20cl'], ['Merlot Proef 187 ml']])('een kleine fles wijn blijft wijn: %s', (naam) => {
        expect(maakPlan([{ ...r('', 12, 5), naam }], [])[0]).toMatchObject({ wijn: true, prijsVoorstelCents: null });
    });
    it.each([['Oud Bruin Merlot 37,5cl fles (Vlaams rood 6%)'], ['Pinot Noir Barrel 37,5cl fles (Fruitbier 7%)'], ['Riesling Gose 25cl fles'], ['Rosé Proef 25cl fles'], ['Port Barrel Stout 75cl fles'], ['Vlaams Rood Port 75cl']])('een klein flesje bier blijft bier: %s', (naam) => {
        expect(maakPlan([{ ...r('', 12, 3), naam }], [])[0].wijn).toBeUndefined();
    });
    it.each([['Malbec Proef 75cl fles'], ['Rosé Proef 75cl fles'], ['Rode huiswijn 75cl fles'], ['Port Proef 75cl fles']])('ook dit is wijn: %s', (naam) => {
        expect(maakPlan([{ ...r('', 6, 7), naam }], [])[0]).toMatchObject({ wijn: true, prijsVoorstelCents: null });
    });
    it.each([[1.5], [2]])('%s kilo is geen aantal dozen of stuks', (aantal) => {
        const items = [{ naam: 'Proefkaas', aantal, prijs: 12, btw_pct: 9, unit: 'kg' }];
        expect(maakUitpaklijst(maakPlan(items, []), new Map(), items).regels[0]).toMatchObject({ bron_aantal: aantal, bron_eenheid: 'kg', bron_prijs_cents: null });
    });
    it('wijn krijgt geen voorstel met de biergrens', () => {
        for (const plan of [maakPlan([r('75cl fles', 6, 7)], [], { wijnleverancier: true }), maakPlan([{ ...r(''), naam: 'Primitivo Proef 75cl fles' }], [])]) {
            expect(plan[0]).toMatchObject({ prijsVoorstelCents: null, wijn: true, let_op: [WIJN_ZONDER_REGEL] });
            const { regels } = maakUitpaklijst(plan);
            expect(regels[0].concept).toMatchObject({ type: 'wijn', prijs_voorstel_cents: null });
        }
    });
    it('een prijs onder de inkoop wordt afgekeurd, een duur voorstel heeft een vlag', () => {
        const plan = maakPlan([r('33cl fles', 12, 6)], []);
        expect(keur([{ ...plan[0], prijsVoorstelCents: 500 }]).punten.join()).toMatch(/onder de inkoop/);
        expect((maakUitpaklijst(plan).regels[0].concept.let_op as string[]).join()).toMatch(/boven € 5/);
    });
});
