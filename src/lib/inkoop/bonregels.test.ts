import { describe, expect, it } from 'vitest';
import { artikelenUit, btwBasis, gramUit, letOpBij, maakVoorstellen, naarProduct, prijsVan, vooraf, woorden, zoekTreffer, type Bon, type BonRegel, type InkoopProduct } from './bonregels';
import { maandenTot, marges, perLeverancier, prijswijzigingen } from './overzicht';

/* Alles verzonnen: geen echte bonnen, leveranciers of prijzen. */
const r = (naam: string, unit: string, prijs: number, aantal: number, btw_pct = 9, totaal: number | null = Math.round(prijs * aantal * 100) / 100): BonRegel => ({ naam, unit, prijs, aantal, totaal, btw_pct });
const bon = (regels: BonRegel[], o: Partial<Bon> = {}): Bon => {
    const netto = regels.reduce((s, x) => s + x.prijs! * x.aantal!, 0);
    return { id: 1, winkel: 'Proefgroothandel', leverancier_id: 7, datum: '2026-12-10', netto, totaal: regels.reduce((s, x) => s + x.prijs! * x.aantal! * (1 + (x.btw_pct ?? 0) / 100), 0), regels, ...o };
};
const p = (naam: string, o: Partial<InkoopProduct> = {}): InkoopProduct => ({ id: naam, naam, type: 'overig', eenheid: 'stuk', prijs_per: 1, winkelprijs_incl_cents: null, inkoop_excl_cents: null, btw_pct: 9, leverancier_id: null, ...o });

describe('met of zonder btw', () => {
    it('leest zonder btw als de regels samen het nettobedrag zijn', () => {
        const b = bon([r('Proefzout', 'stuks', 5, 10)]);
        expect(btwBasis(b, b.regels[0])).toBe('excl');
    });
    it('leest met btw als de regels samen het totaal zijn, en haalt de btw eraf', () => {
        const regels = [r('Proefzout', 'stuks', 10.9, 10)];
        const b = bon(regels, { netto: 100, totaal: 109 });
        expect(btwBasis(b, regels[0])).toBe('incl');
        expect(prijsVan(b, regels[0])).toMatchObject({ cents: expect.closeTo(1000, 5) });
    });
    it('gelooft de regel zelf als het regeltotaal de btw al bevat', () => {
        const regels = [r('Proefdip', 'stuks', 2, 10, 9, 21.8)];
        expect(btwBasis(bon(regels, { netto: null, totaal: null }), regels[0])).toBe('excl');
    });
    it('zegt niets als netto en totaal hetzelfde zijn terwijl er btw op de regel staat', () => {
        const regels = [r('Proefdip', 'stuks', 10, 1)];
        const b = bon(regels, { netto: 10, totaal: 10 });
        expect(btwBasis(b, regels[0])).toBeNull();
        expect(prijsVan(b, regels[0])).toHaveProperty('reden');
    });
    it('zegt niets als de bon niet optelt', () => {
        const regels = [r('Proefdip', 'stuks', 10, 1)];
        expect(btwBasis(bon(regels, { netto: 50, totaal: 60 }), regels[0])).toBeNull();
    });
});

describe('omrekenen', () => {
    const lees = (x: BonRegel, product: InkoopProduct) => naarProduct(prijsVan(bon([x]), x), product);
    it('doos van 24 naar één fles', () => expect(lees(r('Proefblond 33cl fles doos van 24 stuks', 'doos', 48, 0.5, 21), p('Proefblond', { btw_pct: 21 }))).toMatchObject({ cents: 200, hoe: '€ 48,00 voor 24 stuks' }));
    it('per 12 st. in de naam', () => expect(lees(r('Proefjam (Per 12 st.)', 'stuks', 24, 1), p('Proefjam'))).toMatchObject({ cents: 200 }));
    it('kilo naar 100 gram en naar 1000 gram', () => {
        expect(lees(r('Proefham', 'kg', 12.5, 2.4), p('Proefham', { eenheid: 'gram', prijs_per: 100 }))).toMatchObject({ cents: 125 });
        expect(lees(r('Proefkaas', 'kg', 12.5, 2.4), p('Proefkaas', { eenheid: 'gram', prijs_per: 1000 }))).toMatchObject({ cents: 1250 });
    });
    it('een zak van 1 kg naar 100 gram', () => expect(lees(r('Proefpoeder 1 KG', 'stuks', 15, 1), p('Proefpoeder', { eenheid: 'gram', prijs_per: 100 }))).toMatchObject({ cents: 150 }));
    it('kilo naar stuk en liters blijven leeg', () => {
        expect(lees(r('Proefham', 'kg', 12.5, 2), p('Proefham'))).toHaveProperty('reden');
        expect(lees(r('Proefroom 40%', 'l', 5, 2), p('Proefroom'))).toHaveProperty('reden');
        expect(lees(r('Proefkaas blok', 'stuks', 4.5, 15.45), p('Proefkaas'))).toHaveProperty('reden');
    });
    it('12 x 44cl zonder het woord doos: je verkoopprijs beslist', () => {
        const regel = r('Proef ipa BLIK 12x44CL', 'stuks', 36, 1, 21);
        expect(lees(regel, p('Proef ipa', { btw_pct: 21, winkelprijs_incl_cents: 550 }))).toMatchObject({ cents: 300 });
        expect(lees(regel, p('Proef ipa', { btw_pct: 21 }))).toHaveProperty('reden');
    });
    it('gewicht in de naam', () => { expect(gramUit('Proef 1,5 kg')).toBe(1500); expect(gramUit('Proef 10x80gr zak 1kg')).toBeNull(); expect(gramUit('Proef 3 gangen')).toBeNull(); });
});

describe('welk product', () => {
    it('ziet verpakking, percentage, jaartal en leverancier niet als naam', () => expect(woorden('Proefblond (Blond 6,2%) 33cl fles doos van 24 stuks 2023')).toEqual(['proefblond']));
    it('zeker bij dezelfde woorden, ook aan elkaar of in het meervoud', () => {
        expect(zoekTreffer('Boeren Steaks', null, null, [p('Boerensteak')])).toMatchObject({ zekerheid: 'zeker' });
        expect(zoekTreffer('Gulle Jonker', 'Brouwerij Jonker', null, [p('Brouwerij Jonker · Gulle Jonker')])).toMatchObject({ zekerheid: 'zeker' });
    });
    it('waarschijnlijk als er woorden over zijn', () => expect(zoekTreffer('Huis Anders Proef Rosé Zacht', null, null, [p('Proef Rosé Zacht')])).toMatchObject({ zekerheid: 'waarschijnlijk' }));
    it('kiest niet bij twee gelijke, een ander gewicht of een andere btw', () => {
        expect(zoekTreffer('Proefnoten', null, null, [p('Proefnoten', { id: 'a' }), p('Proefnoten', { id: 'b' })])).toBeNull();
        expect(zoekTreffer('Proefnoten zout 140 g', null, null, [p('Proefnoten zout 200 g')])).toBeNull();
        expect(zoekTreffer('Proefbier', null, null, [p('Proefbier', { btw_pct: 21 })], 9)).toBeNull();
    });
    it('neemt bij twee gelijke die van deze leverancier', () => expect(zoekTreffer('Proefnoten', null, 7, [p('Proefnoten', { id: 'a' }), p('Proefnoten', { id: 'b', leverancier_id: 7 })])?.product.id).toBe('b'));
});

describe('voorstellen', () => {
    const lev = new Map([[7, 'Proefgroothandel']]);
    const oud = bon([r('Proefham', 'kg', 10, 2)], { id: 1, datum: '2026-11-01' }), nieuw = bon([r('Proefham', 'kg', 12, 2)], { id: 2, datum: '2026-12-01' });
    const ham = p('Proefham', { eenheid: 'gram', prijs_per: 100, winkelprijs_incl_cents: 218 });
    it('neemt de nieuwste bon, en vinkt alleen een leeg vakje vooraf aan', () => {
        const { voorstellen: [v] } = maakVoorstellen(artikelenUit([oud, nieuw], lev), [ham]);
        expect(v).toMatchObject({ cents: 120, huidigCents: null, bonId: 2, letOp: [] });
        expect(vooraf(v)).toBe(true);
        expect(vooraf({ ...v, huidigCents: 100 })).toBe(false);
        expect(vooraf({ ...v, zekerheid: 'waarschijnlijk' })).toBe(false);
    });
    it('laat weg wat al klopt', () => expect(maakVoorstellen(artikelenUit([nieuw], lev), [{ ...ham, inkoop_excl_cents: 120 }])).toMatchObject({ voorstellen: [], klopt: 1 }));
    it('volgt wat jij onthield, ook "geen winkelproduct"', () => {
        const a = artikelenUit([nieuw], lev), k = { leverancier_sleutel: a[0].leverancierSleutel, regel_sleutel: a[0].regelSleutel };
        expect(maakVoorstellen(a, [ham, p('Iets anders', { eenheid: 'gram', prijs_per: 100 })], [{ ...k, winkel_product_id: 'Iets anders' }]).voorstellen[0]).toMatchObject({ product: 'Iets anders', zekerheid: 'gekoppeld' });
        expect(maakVoorstellen(a, [ham], [{ ...k, winkel_product_id: null }])).toMatchObject({ voorstellen: [], zonder: [] });
    });
    it('waarschuwt bij inkoop boven de verkoopprijs', () => expect(letOpBij(250, ham)).toEqual(['duurder dan je verkoopprijs']));
    it('ziet de prijsstijging, en dezelfde prijs niet', () => {
        expect(prijswijzigingen(artikelenUit([oud, nieuw], lev), '2026-10-01')).toMatchObject([{ van: 1000, naar: 1200, pct: 20, per: 'kg', vreemd: false }]);
        expect(prijswijzigingen(artikelenUit([oud, { ...oud, id: 3, datum: '2026-12-01' }], lev), '2026-10-01')).toEqual([]);
    });
});

describe('twijfel op de bonregel', () => {
    const lev = new Map([[7, 'Proefgroothandel'], [8, 'Andere Proefhandel']]);
    const gram = (o: Partial<InkoopProduct> = {}) => p('Proefkaas', { eenheid: 'gram', prijs_per: 100, ...o });
    const een = (x: BonRegel, product: InkoopProduct) => maakVoorstellen(artikelenUit([bon([x])], lev), [product]);
    it('telt "2 x 500 g" als een kilo, en vinkt het nooit vooraf aan', () => {
        expect([gramUit('Proefkaas 2 x 500 g'), gramUit('Proefkaas 500g x 2'), gramUit('Proefkaas 2 x 500 g (1 kg)'), gramUit('Proefkaas 3 x 2 x 500 g')]).toEqual([1000, 1000, 1000, null]);
        const { voorstellen: [v] } = een(r('Proefkaas 2 x 500 g', 'stuks', 10, 1), gram());
        expect(v.cents).toBe(100);
        expect(v.letOp).toHaveLength(1);
        expect(vooraf(v)).toBe(false);
    });
    it('laat de prijs per stuk open bij "2 x 500 g", tenzij je verkoopprijs beslist', () => {
        const regel = r('Proefkaas 2 x 500 g', 'stuks', 10, 1);
        expect(een(regel, p('Proefkaas 500 g'))).toMatchObject({ voorstellen: [], zonder: [{ reden: expect.stringContaining('één pak') }] });
        const { voorstellen: [v] } = een(regel, p('Proefkaas 500 g', { winkelprijs_incl_cents: 654 }));
        expect(v.cents).toBe(500);
        expect(vooraf(v)).toBe(false);
    });
    it('gokt geen gewicht bij "500 g, 2 stuks"', () => expect(een(r('Proefkaas 500 g 2 stuks', 'stuks', 10, 1), gram()).voorstellen).toEqual([]));
    it('rekent met wat je na korting op de regel betaalde, en laat dat nakijken', () => {
        const regels = [r('Proefzout', 'stuks', 10, 2, 9, 15), r('Proefdip', 'stuks', 5, 1)];
        const b = bon(regels, { netto: 20, totaal: 21.8 });
        expect(prijsVan(b, regels[0])).toMatchObject({ cents: 750, letOp: ['met korting op deze regel'] });
        expect(prijsVan(b, regels[1])).toMatchObject({ cents: 500 });
        const { voorstellen } = maakVoorstellen(artikelenUit([b], lev), [p('Proefzout'), p('Proefdip')]);
        expect(voorstellen.map((v) => [v.product, vooraf(v)])).toEqual([['Proefdip', true], ['Proefzout', false]]);
    });
    it('ziet een regeltotaal zonder btw niet als korting', () => {
        const regels = [r('Proefzout', 'stuks', 10.9, 1, 9, 10)];
        expect(prijsVan(bon(regels, { netto: 10, totaal: 10.9 }), regels[0])).toEqual({ cents: expect.closeTo(1000, 5), per: 'stuk', gramPerStuk: null, stuksPerDoos: 1 });
    });
    it('een retour of iets gratis verbergt de laatste goede prijs niet', () => {
        const goed = bon([r('Proefzout', 'stuks', 5, 2)], { id: 1, datum: '2026-12-01' });
        for (const terug of [r('Proefzout', 'stuks', 5, -1), r('Proefzout', 'stuks', -5, 1), r('Proefzout', 'stuks', 0, 1)]) {
            expect(maakVoorstellen(artikelenUit([goed, bon([terug], { id: 2, datum: '2026-12-08' })], lev), [p('Proefzout')])).toMatchObject({ voorstellen: [{ cents: 500, bonId: 1 }], zonder: [] });
        }
    });
    it('toont de nieuwere prijs van een andere leverancier, ook naast een onthouden keuze', () => {
        const oud = bon([r('Proefzout grof', 'stuks', 5, 1)], { id: 1, datum: '2026-10-01' }), nieuw = bon([r('Proefzout', 'stuks', 6, 1)], { id: 2, datum: '2026-12-01', leverancier_id: 8 });
        const a = artikelenUit([oud, nieuw], lev), k = a.find((x) => x.leverancierId === 7)!;
        const keuze = [{ leverancier_sleutel: k.leverancierSleutel, regel_sleutel: k.regelSleutel, winkel_product_id: 'Proefzout' }];
        expect(maakVoorstellen(a, [p('Proefzout')], keuze).voorstellen).toMatchObject([{ cents: 600, leverancier: 'Andere Proefhandel', bonId: 2 }]);
    });
    it('een nieuwere prijs met een naam die niet precies klopt wint niet, maar blijft zichtbaar', () => {
        const oud = bon([r('Proef Rosé Zacht', 'stuks', 5, 1)], { id: 1, datum: '2026-10-01' }), nieuw = bon([r('Huis Anders Proef Rosé Zacht', 'stuks', 6, 1)], { id: 2, datum: '2026-12-01', leverancier_id: 8 });
        const uit = maakVoorstellen(artikelenUit([oud, nieuw], lev), [p('Proef Rosé Zacht')]);
        expect(uit.voorstellen).toMatchObject([{ cents: 500, bonId: 1 }]);
        expect(vooraf(uit.voorstellen[0])).toBe(false);
        expect(uit.zonder).toMatchObject([{ bonId: 2, product: 'Proef Rosé Zacht' }]);
    });
});

describe('cijfers', () => {
    it('meldt bonnen die niet optellen of geen bedrag zonder btw hebben, en verandert niets', () => {
        const b = (id: number, o: Partial<Bon>) => bon([], { id, netto: 100, btw: 9, totaal: 109, ...o });
        const u = perLeverancier([b(1, {}), b(2, { btw: 8.96 }), b(3, { totaal: 120 }), b(4, { netto: 0, btw: 0, totaal: 50 }), b(5, { netto: null }), b(6, { btw: null, totaal: 121 }), b(7, { totaal: 120, datum: '2020-01-01' })], new Map(), ['2026-12']);
        expect(u.nakijken).toMatchObject([{ bonId: 5, wat: 'geen-netto' }, { bonId: 4, wat: 'geen-netto' }, { bonId: 3, wat: 'telt-niet-op' }]);
        expect(u).toMatchObject({ zonderBedrag: 2, maandtotaal: [40000] });
    });
    it('telt per maand, over het jaar heen, en laat onbekend geen nul zijn', () => {
        const m = maandenTot('2027-01-15', 3);
        expect(m).toEqual(['2026-11', '2026-12', '2027-01']);
        const u = perLeverancier([bon([r('x', 'kg', 10, 1)]), bon([r('x', 'kg', 5, 1)], { netto: null }), bon([], { datum: null })], new Map(), m);
        expect(u).toMatchObject({ zonderBedrag: 1, zonderDatum: 1, maandtotaal: [0, 1000, 0] });
        expect(u.rijen[0]).toMatchObject({ cents: 1000, bonnen: 2, zonderBedrag: 1 });
    });
    it('marge zonder btw, laagste eerst, en onbekend apart', () => {
        const m = marges([p('goed', { inkoop_excl_cents: 100, winkelprijs_incl_cents: 218 }), p('laag', { inkoop_excl_cents: 150, winkelprijs_incl_cents: 218 }), p('leeg'), p('geen prijs', { inkoop_excl_cents: 5 })]);
        expect(m.rijen.map((x) => [x.naam, Math.round(x.marge * 100)])).toEqual([['laag', 25], ['goed', 50]]);
        expect(m).toMatchObject({ zonderInkoop: 1, zonderVerkoop: 1 });
    });
});
