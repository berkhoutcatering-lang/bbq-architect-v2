import { describe, expect, it } from 'vitest';
import { bouwBestelblad, gekoppeldeLeveringen, leveringTeken, leveringTekst, type BladBron, watErop } from './blad';
import { isCompleet, mailStand } from './klaarzetten';

const DI = '2027-01-05';
const item = (naam: string, over = {}) => ({ naam, qty_ordered: 3, unit: 'kg', pack_label: null, est_total_eur: 30, price_unknown: false, ...over });
const lev = (id: number, naam: string, over = {}) => ({ id, naam, type: 'Groothandel', email: null, tel: null, lead_time_days: null, order_cutoff: null, voorkeur_rang: null, ...over });
const bron = (over: Partial<BladBron> = {}): BladBron => ({ keuken: [], winkel: [], leveranciers: [], verstuurd: [], vaak: new Map(), winkelproducten: 388, metMinimum: 0, ongekoppeld: 0, vandaag: DI, klok: '11:20', ...over });

describe('bestelblad', () => {
    it('zet keuken en winkel van één leverancier bij elkaar en rekent het bedrag', () => {
        const b = bouwBestelblad(bron({
            leveranciers: [lev(1, 'Hunze', { order_cutoff: 'di 15:00', email: 'x@example.com' })],
            keuken: [{ leverancier_id: 1, leverancier_naam: 'Hunze', items: [item('Procureur'), item('Rub', { price_unknown: true, est_total_eur: 0 })] }],
            winkel: [{ leverancier_id: 1, leverancier_naam: 'Hunze', items: [item('Droge worst', { pack_label: '2 dozen (12)', est_total_eur: 12.5 })] }],
        }));
        expect(b.voorstellen).toHaveLength(1);
        expect(b.voorstellen[0]).toMatchObject({ id: 1, naam: 'Hunze', email: 'x@example.com', sluiting: { dag: DI, tijd: '15:00' } });
        expect(b.voorstellen[0].lijsten).toMatchObject([
            { plek: 'keuken', href: '/inkoop', regels: [{ naam: 'Procureur', hoeveel: '3 kg' }, { naam: 'Rub', hoeveel: '3 kg' }], totaalCents: 3000, zonderPrijs: 1 },
            { plek: 'winkel', href: '/winkel/bestellijst', regels: [{ naam: 'Droge worst', hoeveel: '2 dozen (12)' }], totaalCents: 1250, zonderPrijs: 0 },
        ]);
    });
    it('wat het eerst weg moet staat bovenaan, zonder besteltijd achteraan', () => {
        const b = bouwBestelblad(bron({
            leveranciers: [lev(1, 'A'), lev(2, 'B', { order_cutoff: 'do' }), lev(3, 'C', { order_cutoff: 'di 15:00' })],
            keuken: [1, 2, 3].map((id) => ({ leverancier_id: id, leverancier_naam: 'ABC'[id - 1], items: [item('x')] })),
        }));
        expect(b.voorstellen.map((v) => v.naam)).toEqual(['C', 'B', 'A']);
        expect(b.voorstellen[2].sluiting).toBeNull();
    });
    it('zonder leverancier blijft het zichtbaar, met die naam', () => {
        const b = bouwBestelblad(bron({ keuken: [{ leverancier_id: null, leverancier_naam: 'Onbekend', items: [item('Zout')] }] }));
        expect(b.voorstellen[0]).toMatchObject({ id: null, naam: 'Nog geen leverancier gekozen' });
    });
    it('een levering krijgt een dag als de levertijd bekend is, en nooit een tijd', () => {
        const b = bouwBestelblad(bron({
            leveranciers: [lev(1, 'Hunze', { lead_time_days: 2 }), lev(2, 'Noord')],
            verstuurd: [{ id: 'a', leverancier_id: 1, sent_at: '2027-01-04T10:00:00Z', regels: 4 }, { id: 'b', leverancier_id: 2, sent_at: '2027-01-04T10:00:00Z', regels: 1 }],
        }));
        expect(b.onderweg).toMatchObject([{ id: 'a', naam: 'Hunze', verstuurd: '2027-01-04', verwacht: '2027-01-06', regels: 4 }, { id: 'b', naam: 'Noord', verstuurd: '2027-01-04', verwacht: null, regels: 1 }]);
    });
    it('bij besteltijden staat bovenaan waar je echt koopt', () => {
        const b = bouwBestelblad(bron({ leveranciers: [lev(1, 'Aap'), lev(2, 'Noot'), lev(3, 'Mies', { order_cutoff: 'wo' })], vaak: new Map([[2, 4]]) }));
        expect(b.leveranciers.map((l) => [l.naam, l.vast])).toEqual([['Mies', true], ['Noot', true], ['Aap', false]]);
    });
});

it('geeft door hoeveel ingrediënten nog niet gekoppeld zijn: daarvan mist het voorstel de behoefte', () => {
    expect(bouwBestelblad(bron({ ongekoppeld: 3 })).ongekoppeld).toBe(3);
});

describe('waar het aantal vandaan komt', () => {
    const regel = (over: object, plek: 'keuken' | 'winkel' = 'keuken') => bouwBestelblad(bron({ leveranciers: [lev(1, 'A')], [plek]: [{ leverancier_id: 1, leverancier_naam: 'A', items: [item('x', over)] }] })).voorstellen[0].lijsten[0].regels[0];
    it('keuken: wat er nodig is, wat er ligt en wat er komt', () => {
        expect(regel({ herkomst: 'recepten', reserved_buffered_qty: 5.5, par_level: 2, current_stock: 3, in_flight_qty: 1.5, mist: [] }).waarom).toBe('nodig voor het werk 5,5 kg · altijd in huis 2 kg · er ligt 3 kg · onderweg 1,5 kg');
    });
    it('nog nooit geteld staat erbij: dan is wat er ligt geen gemeten getal', () => {
        expect(regel({ herkomst: 'recepten', reserved_buffered_qty: 5, current_stock: 0, mist: ['voorraad'] })).toMatchObject({ waarom: 'nodig voor het werk 5 kg · nog nooit geteld, gerekend met 0 kg', mist: ['voorraad'] });
    });
    it('winkel met een minimum: de verkoop per week staat erachter, en nooit dubbel', () => {
        expect(regel({ herkomst: 'minimum', uitleg: '3 st. vrij', verkocht_per_week: 7, unit: 'stuk' }, 'winkel').waarom).toBe('3 st. vrij. Verkocht: 7 stuks per week');
        expect(regel({ herkomst: 'verkoop', uitleg: '7 st. per week verkocht', verkocht_per_week: 7, unit: 'stuk' }, 'winkel').waarom).toBe('7 st. per week verkocht');
    });
    it('wat er van de leverancier nog mist', () => {
        const b = bouwBestelblad(bron({ leveranciers: [lev(1, 'A'), lev(2, 'B', { email: 'b@example.com', order_cutoff: 'di', lead_time_days: 0 })] }));
        expect(b.leveranciers.map((l) => [l.naam, l.ontbreekt])).toEqual([['B', []], ['A', ['e-mailadres', 'besteldag', 'levertijd']]]);
    });
    it('zonder aantal: per leverancier, zonder leverancier achteraan', () => {
        const z = (naam: string, leverancier_id: number | null) => ({ naam, leverancier_id, mist: ['voorraad' as const], uitleg: 'Nog niet geteld.' });
        const b = bouwBestelblad(bron({ leveranciers: [lev(1, 'A')], zonderAantal: [z('Wijn', null), z('Tonic', 1), z('Cola', 1)] }));
        expect(b.zonderAantal.map((g) => [g.naam, g.producten.map((x) => x.naam)])).toEqual([['A', ['Cola', 'Tonic']], ['Nog geen leverancier gekozen', ['Wijn']]]);
    });
    it('komt een aantal uit de verkoop van december, dan staat dat erbij', () => {
        const winkel = [{ leverancier_id: 1, leverancier_naam: 'A', items: [item('x', { herkomst: 'verkoop' })] }];
        expect(['2026-11-30', '2026-12-01', '2027-01-28', '2027-01-29'].map((vandaag) => bouwBestelblad(bron({ vandaag, winkel })).decemberTelt)).toEqual([false, true, true, false]);
        expect(bouwBestelblad(bron({ vandaag: '2026-12-01' })).decemberTelt).toBe(false);
    });
});

describe('klaargezet', () => {
    const klaar = (hoeveel: string) => [{ id: 'k', leverancier_id: 1, plek: 'keuken' as const, op: DI, regels: [{ naam: 'x', hoeveel }] }];
    const blad = (hoeveel: string) => bouwBestelblad(bron({ leveranciers: [lev(1, 'A', { tel: '0612' })], klaar: klaar(hoeveel), keuken: [{ leverancier_id: 1, leverancier_naam: 'A', items: [item('x')] }] }));
    it('het voorstel weet dat hij al klaarstaat, en of er iets veranderd is', () => {
        expect(blad('3 kg').voorstellen[0].lijsten[0].klaar).toEqual({ id: 'k', anders: false });
        expect(blad('2 kg').voorstellen[0].lijsten[0].klaar).toEqual({ id: 'k', anders: true });
        expect(blad('3 kg').klaar).toMatchObject([{ id: 'k', naam: 'A', telefoon: '0612', regels: [{ naam: 'x', hoeveel: '3 kg' }] }]);
    });
    it('de kaart zelf zegt of hij nog klopt, ook als er niets meer nodig is', () => {
        expect(blad('3 kg').klaar[0]).toMatchObject({ stand: 'klopt', erbij: [], regels: [{ nu: null }] });
        expect(blad('2 kg').klaar[0]).toMatchObject({ stand: 'anders', regels: [{ hoeveel: '2 kg', nu: '3 kg' }] });
        const met = (items: ReturnType<typeof item>[]) => bouwBestelblad(bron({ leveranciers: [lev(1, 'A')], klaar: klaar('3 kg'), keuken: items.length ? [{ leverancier_id: 1, leverancier_naam: 'A', items }] : [] })).klaar[0];
        expect(met([item('y')])).toMatchObject({ stand: 'anders', regels: [{ naam: 'x', nu: 'niets' }], erbij: [{ naam: 'y', hoeveel: '3 kg' }] });
        expect(met([])).toMatchObject({ stand: 'niets', regels: [{ nu: null }], erbij: [] });
        /* Nodig voor de winkel of bij een ander telt niet voor deze. */
        expect(bouwBestelblad(bron({ leveranciers: [lev(1, 'A')], klaar: klaar('3 kg'), winkel: [{ leverancier_id: 1, leverancier_naam: 'A', items: [item('x')] }] })).klaar[0].stand).toBe('niets');
    });
    it('een mail die gestart is: eerst bezig, daarna niet zeker', () => {
        const nu = Date.parse('2027-01-05T10:00:00Z'), n = (t: string) => mailStand(`mailen:2027-01-05T${t}Z`, nu);
        expect([n('09:59:00'), n('09:50:00'), mailStand(null, nu), mailStand('Zelf besteld', nu)]).toEqual(['bezig', 'onzeker', null, null]);
    });
    it('een half opgeslagen bestelling telt niet als klaar', () => {
        const i = { inventory_id: 1, winkel_product_id: null, naam: 'x', qty: 3, hoeveel: '3 kg' }, l = { inventory_id: 1, winkel_product_id: null, naam: 'x', qty_ordered: '3.000' };
        expect(isCompleet([i], [l])).toBe(true);
        expect(isCompleet([i], [])).toBe(false);
        expect(isCompleet([i], [{ ...l, qty_ordered: 2 }])).toBe(false);
        expect(isCompleet([], [])).toBe(false);
        /* Regels van een andere route (prijsvergelijking) hebben geen tekst voor de mail. */
        expect(isCompleet([{ naam: 'x', qty: 3 }], [l])).toBe(false);
    });
});

describe('onderweg', () => {
    const A = '00000000-0000-4000-8000-00000000000a', B = '00000000-0000-4000-8000-00000000000b';
    const o = (over = {}) => ({ id: 'o', leverancier_id: 1, sent_at: '2027-01-01T10:00:00Z', regels: 2, ...over });
    const bij = (notitie: string | null, sent_at = '2026-12-22T10:00:00Z', plek: 'winkel' | 'keuken' = 'winkel') => ({ notitie, sent_at, plek });
    const onderweg = (over: Partial<BladBron>, l = {}) => bouwBestelblad(bron({ leveranciers: [lev(1, 'A', l)], verstuurd: [o()], ...over })).onderweg;
    it('blijft staan hoe oud hij ook is, en vraagt dan of hij al binnen is', () => {
        expect(onderweg({ verstuurd: [o({ sent_at: '2026-10-01T10:00:00Z' })] })).toMatchObject([{ oud: true, verwacht: null }]);
        expect(onderweg({})).toMatchObject([{ oud: false }]);
        expect(onderweg({}, { lead_time_days: 1 })).toMatchObject([{ oud: true, verwacht: '2027-01-02' }]);
        expect(onderweg({}, { lead_time_days: 4 })).toMatchObject([{ oud: false, verwacht: DI }]);
    });
    it('een levering die het kantoor daarna boekte: is dat deze?', () => {
        const levering = (id: string, over = {}) => ({ id, leverancier_id: 1, geboekt_at: '2027-01-04T10:00:00Z', ...over });
        expect(onderweg({ leveringen: [levering(A)] })[0].levering).toEqual({ id: A, dag: '2027-01-04' });
        expect(onderweg({ leveringen: [levering(A, { leverancier_id: 2 })] })[0].levering).toBeNull();
        /* Pas na de levering op "besteld" getikt, of eerder klaargezet: dan kan het deze nog zijn. Verder terug niet. */
        const eerder = [levering(A, { geboekt_at: '2026-12-31T10:00:00Z' })], ouder = [levering(A, { geboekt_at: '2026-12-20T10:00:00Z' })];
        expect(onderweg({ leveringen: eerder })[0].levering?.id).toBe(A);
        expect(onderweg({ leveringen: ouder })[0].levering).toBeNull();
        expect(onderweg({ leveringen: ouder, verstuurd: [o({ gemaakt: '2026-12-19T10:00:00Z' })] })[0].levering?.id).toBe(A);
        /* Al bij een andere bestelling, of je zei al nee: dan de volgende. */
        expect(onderweg({ leveringen: [levering(A), levering(B, { geboekt_at: '2027-01-05T07:00:00Z' })], gekoppeld: gekoppeldeLeveringen([bij(null), bij(`Zelf besteld\n${leveringTeken(A, true)}`)]) })[0].levering?.id).toBe(B);
        expect(onderweg({ leveringen: [levering(A)], verstuurd: [o({ notitie: leveringTeken(A, false) })] })[0].levering).toBeNull();
        expect(gekoppeldeLeveringen([bij(leveringTeken(A, false))]).size).toBe(0);
    });
    it('twee bestellingen in één levering: de tweede krijgt ook een vraag, tot hij antwoordt', () => {
        const levering = (id: string, over = {}) => ({ id, leverancier_id: 1, geboekt_at: '2027-01-04T10:00:00Z', ...over });
        const welke = 'de winkelbestelling van dinsdag 22 december', gekoppeld = gekoppeldeLeveringen([bij(leveringTeken(A, true))]);
        expect(onderweg({ leveringen: [levering(A)], gekoppeld })[0].levering).toEqual({ id: A, dag: '2027-01-04', samen: welke });
        /* Een levering die nog nergens bij hoort gaat voor, ook als die later kwam. */
        expect(onderweg({ leveringen: [levering(A), levering(B, { geboekt_at: '2027-01-05T07:00:00Z' })], gekoppeld })[0].levering).toEqual({ id: B, dag: '2027-01-05' });
        expect(onderweg({ leveringen: [levering(A)], gekoppeld, verstuurd: [o({ notitie: leveringTeken(A, false) })] })[0].levering).toBeNull();
        expect(onderweg({ leveringen: [levering(A)], gekoppeld, verstuurd: [o({ sent_at: '2027-01-04T11:00:00Z' })] })[0].levering).toBeNull();
        expect(onderweg({ leveringen: [levering(A, { leverancier_id: 2 })], gekoppeld })[0].levering).toBeNull();
        /* Een bestelling van maanden terug zat niet in een levering die al bij een andere hoort. */
        expect(onderweg({ leveringen: [levering(A)], gekoppeld, verstuurd: [o({ sent_at: '2026-10-01T10:00:00Z' })] })[0].levering).toBeNull();
        expect(onderweg({ leveringen: [levering(A)], verstuurd: [o({ sent_at: '2026-10-01T10:00:00Z' })] })[0].levering?.id).toBe(A);
        /* Horen er al twee bij, dan staan ze er allebei. */
        expect(gekoppeldeLeveringen([bij(leveringTeken(A, true)), bij(leveringTeken(A, true), '2026-12-23T10:00:00Z', 'keuken')]).get(A)).toBe(`${welke} en de keukenbestelling van woensdag 23 december`);
        expect(leveringTekst({ id: A, dag: '2027-01-04', samen: welke }, 'A')).toBe(`Op maandag 4 januari is er een levering van A geteld en geboekt. Die hoort al bij ${welke}. Zat deze bestelling in dezelfde levering?`);
    });
    it('een andere of geen leverancier op de bestelling: alleen vragen als er een product van op de levering stond', () => {
        const l = { id: A, leverancier_id: 2, geboekt_at: '2027-01-04T10:00:00Z', producten: ['blond', 'fris'] };
        for (const leverancier_id of [1, null]) {
            const zoek = (over = {}, r: Partial<BladBron> = {}) => onderweg({ leveringen: [l], verstuurd: [o({ leverancier_id, producten: ['fris'], ...over })], ...r })[0].levering;
            expect(zoek()).toEqual({ id: A, dag: '2027-01-04', anders: true });
            expect(zoek({ producten: ['kaas'] })).toBeNull();
            expect(zoek({ sent_at: '2026-11-20T10:00:00Z' })).toBeNull();
            /* Hoort hij al bij een andere bestelling, dan zat deze er misschien ook in. Alleen wat voor de levering besteld was. */
            const gekoppeld = new Map([[A, 'de winkelbestelling']]);
            expect(zoek({}, { gekoppeld })).toEqual({ id: A, dag: '2027-01-04', anders: true, samen: 'de winkelbestelling' });
            expect(zoek({ producten: ['kaas'] }, { gekoppeld })).toBeNull();
            expect(zoek({ sent_at: '2027-01-04T11:00:00Z' }, { gekoppeld })).toBeNull();
            expect(zoek({ notitie: leveringTeken(A, false) }, { gekoppeld })).toBeNull();
        }
        /* Een levering van de leverancier zelf gaat voor. */
        expect(onderweg({ leveringen: [l, { id: B, leverancier_id: 1, geboekt_at: '2027-01-05T07:00:00Z' }], verstuurd: [o({ producten: ['fris'] })] })[0].levering).toEqual({ id: B, dag: '2027-01-05' });
        expect(leveringTekst({ id: A, dag: '2027-01-04', anders: true }, 'A')).toContain('op een andere leverancierskaart');
    });
    it('zolang die vraag openstaat telt de levering dubbel: het voorstel van die leverancier zegt dat', () => {
        const leveringen = [{ id: A, leverancier_id: 1, geboekt_at: '2027-01-04T10:00:00Z' }];
        const laag = (notitie: string | null) => bouwBestelblad(bron({
            leveranciers: [lev(1, 'A'), lev(2, 'B')], leveringen, verstuurd: [o({ notitie })], winkel: [1, 2].map((id) => ({ leverancier_id: id, leverancier_naam: 'x', items: [item('Bier')] })),
        })).voorstellen.map((v) => [v.naam, Boolean(v.teLaag)]);
        expect(laag(null)).toEqual(expect.arrayContaining([['A', true], ['B', false]]));
        expect(laag(leveringTeken(A, false))).toEqual(expect.arrayContaining([['A', false], ['B', false]]));
    });
});

it('watErop: hooguit drie producten met hun aantal, en hoeveel er nog zijn', () => {
    const r = (naam: string, qty_ordered: number | string, unit: string | null = 'stuk') => ({ naam, qty_ordered, unit });
    expect(watErop([r('Dubbel', 24), r('Kaas', '1.5', 'kg')])).toBe('24 x Dubbel, 1,5 kg Kaas');
    expect(watErop(['A', 'B', 'C', 'D', 'E'].map((n) => r(n, 1, null)))).toBe('1 x A, 1 x B, 1 x C, en nog 2');
    expect(watErop([])).toBe('');
});
