import { describe, expect, it } from 'vitest';
import { allergieMail, allergieSleutel, allergieVragen, bijnaOp, keukenklussen, isKantoorTaak, klusFilter, klusSleutel, klusVoorstellen, lopendeKlussen, nogVoorbereiden, stapSleutel, uiterlijkBeginnen, weekOpdrachten, weekstappen, type KlusRij, type WeekOrder } from './week';
import type { ArtikelStappen, GerechtStap } from '@/lib/keukenplanner/gerechtStappen';

const MA = '2027-01-04'; // maandag
const GEEN = { vegetarisch: 0, veganistisch: 0, glutenvrij: 0, allergenen: [] as string[], overig: [] as string[] };
const regel = (over: Partial<WeekOrder['winkel_order_regels'][number]> = {}) => ({ id: 1, naam: 'Gourmetschaal basis', aantal: 8, klaar_op: '2027-01-07', klaargezet_at: null, opgehaald_at: null, alcohol: false, event_id: 40, ...over });
const order = (id: number, over: Partial<WeekOrder> = {}, regels = [regel()]): WeekOrder => ({
    id, nummer: `HB-${id}`, contact_naam: `Proef ${id}`, contact_email: `proef${id}@example.com`, contact_telefoon: null, opmerking: null, wensen: GEEN, winkel_order_regels: regels, ...over,
});

describe('keukenklussen voorstellen', () => {
    it('legt het maken op de laatste winkeldag voor het ophalen', () => {
        const [v] = klusVoorstellen([order(1)], [], MA);
        expect(v).toMatchObject({ orderId: 1, ophaaldag: '2027-01-07', dag: '2027-01-06', titel: 'Proef 1', wat: '8× Gourmetschaal basis' });
        expect(v.dagen).toEqual(['2027-01-04', '2027-01-05', '2027-01-06', '2027-01-07']);
    });
    it('op dinsdag ophalen: op dinsdag zelf, want maandag is geen winkeldag', () => {
        expect(klusVoorstellen([order(1, {}, [regel({ klaar_op: '2027-01-05' })])], [], MA)[0].dag).toBe('2027-01-05');
    });
    it('dinsdag na het weekend hoort nog bij de zaterdag van deze week, woensdag niet meer', () => {
        const v = klusVoorstellen([order(1, {}, [regel({ klaar_op: '2027-01-12' })]), order(2, {}, [regel({ klaar_op: '2027-01-13' })])], [], MA);
        expect(v.map((x) => [x.orderId, x.dag])).toEqual([[1, '2027-01-09']]);
    });
    it('drank hoeft niemand te maken, en wat klaarstaat ook niet meer', () => {
        expect(klusVoorstellen([order(1, {}, [regel({ alcohol: true })]), order(2, {}, [regel({ klaargezet_at: '2027-01-04T09:00:00Z' })]), order(3, {}, [regel({ klaar_op: '2027-01-02' })])], [], MA)).toEqual([]);
    });
    it('bundelt de regels van één dag en houdt twee ophaaldagen uit elkaar', () => {
        const v = klusVoorstellen([order(1, {}, [regel(), regel({ id: 2, naam: 'Satésaus', aantal: 1 }), regel({ id: 3, klaar_op: '2027-01-08' })])], [], MA);
        expect(v.map((x) => [x.ophaaldag, x.wat])).toEqual([['2027-01-07', '8× Gourmetschaal basis, Satésaus'], ['2027-01-08', '8× Gourmetschaal basis']]);
    });
    it('stelt niet nog eens voor wat al verdeeld is of niet nodig was', () => {
        const rij = (status: string): KlusRij => ({ id: 9, text: 'x', dagen: 1, status, batch_key: klusSleutel(1, '2027-01-07') });
        expect(klusVoorstellen([order(1)], [rij('planned')], MA)).toEqual([]);
        expect(klusVoorstellen([order(1)], [rij('skipped')], MA)).toEqual([]);
    });
});

describe('verdeelde klussen', () => {
    const rij = (over: Partial<KlusRij> = {}): KlusRij => ({ id: 9, text: 'Proef 1: 8× Gourmetschaal basis', dagen: 1, status: 'planned', batch_key: klusSleutel(1, '2027-01-07'), ...over });
    it('rekent de dag uit vanaf de ophaaldag', () => {
        expect(keukenklussen([rij()])).toEqual([{ id: 9, orderId: 1, ophaaldag: '2027-01-07', dag: '2027-01-06', tekst: 'Proef 1: 8× Gourmetschaal basis', klaar: false }]);
        expect(keukenklussen([rij({ status: 'done', dagen: 0 })])[0]).toMatchObject({ dag: '2027-01-07', klaar: true });
    });
    it('laat weg wat niet nodig was of niet van een bestelling is', () => {
        expect(keukenklussen([rij({ status: 'skipped' }), rij({ batch_key: null }), rij({ batch_key: 'comp-12' })])).toEqual([]);
    });
});

describe('grote klussen in kleine taken', () => {
    const stap = (tekst: string, minuten: number | null = null, deel: string | null = null): GerechtStap => ({ tekst, minuten, deel });
    const bron = (...g: [string, string, GerechtStap[]][]): ArtikelStappen => new Map(g.map(([artikel, gerechtId, stappen]) => [artikel, { gerechtId, stappen }]));
    const metArtikel = (artikel_id: string, over = {}) => regel({ artikel_id, ...over });

    it('één taak per stap van het gerecht; wat geen tijd heeft blijft leeg', () => {
        const [v] = klusVoorstellen([order(1, {}, [metArtikel('a')])], [], MA, bron(['a', 'g', [stap('Snijden', 45), stap('Opmaken')]]));
        expect(v.stappen).toEqual([{ nr: 1, tekst: '8× Gourmetschaal basis · Snijden', minuten: 45, eerder: 0, onzeker: true }, { nr: 2, tekst: '8× Gourmetschaal basis · Opmaken', minuten: null, eerder: 0, onzeker: true }]);
        expect(v).toMatchObject({ dag: '2027-01-06', wat: '8× Gourmetschaal basis' });
    });
    it('zonder stappen blijft het één klus, zoals het was', () => {
        expect(klusVoorstellen([order(1, {}, [metArtikel('a')])], [], MA, bron(['ander', 'g', [stap('x')]]))[0]).not.toHaveProperty('stappen');
    });
    it('twee artikelen van hetzelfde gerecht krijgen de stappen één keer, en een regel zonder stappen is zelf een taak', () => {
        const s = [stap('Snijden', 10)];
        const [v] = klusVoorstellen([order(1, {}, [metArtikel('a', { naam: 'Klein', aantal: 1 }), metArtikel('b', { id: 2, naam: 'Groot', aantal: 2 }), regel({ id: 3, naam: 'Los brood', aantal: 1 })])], [], MA, bron(['a', 'g', s], ['b', 'g', s]));
        expect(v.stappen!.map((x) => [x.nr, x.tekst, x.minuten])).toEqual([[1, 'Klein, 2× Groot · Snijden', 10], [2, 'Los brood', null]]);
    });
    it('de nummers van de taken hangen niet af van de volgorde waarin de database de regels geeft', () => {
        const regels = [metArtikel('a'), regel({ id: 2, naam: 'Los brood', aantal: 1 })], b = bron(['a', 'g', [stap('Snijden', 10)]]);
        const [een, twee] = [regels, [...regels].reverse()].map((r) => klusVoorstellen([order(1, {}, r)], [], MA, b)[0]);
        expect(twee).toEqual(een);
    });
    it('zegt uit de tijden in het recept wanneer iets uiterlijk moet beginnen; een bouwsteen gaat voor het gerecht', () => {
        const [v] = klusVoorstellen([order(1, {}, [metArtikel('a')])], [], MA, bron(['a', 'g', [stap('Pekel: Pekelen', 2880, 'Pekel'), stap('Saus: Koken', 60, 'Saus'), stap('Roken', 480), stap('Snijden')]]));
        expect(v.stappen!.map((x) => x.eerder)).toEqual([2, 0, 0, 0]);
        expect(v.stappen!.map((x) => uiterlijkBeginnen(x, '2027-01-07'))).toEqual(['2027-01-05', null, null, null]);
        /* Snijden heeft geen tijd: alles wat ervoor komt moet misschien nog eerder beginnen. */
        expect(v.stappen!.map((x) => x.onzeker)).toEqual([true, true, true, true]);
        expect(klusVoorstellen([order(1, {}, [metArtikel('a')])], [], MA, bron(['a', 'g', [stap('Snijden'), stap('Pekelen', 2880)]]))[0].stappen!.map((x) => [x.eerder, x.onzeker])).toEqual([[2, true], [2, undefined]]);
    });
    it('is hij verdeeld in kleine taken, dan staat hij er niet nog eens als voorstel', () => {
        const rij: KlusRij = { id: 1, text: 'x', dagen: 1, status: 'done', batch_key: stapSleutel(klusSleutel(1, '2027-01-07'), 2) };
        expect(klusVoorstellen([order(1), order(11)], [rij], MA).map((v) => v.orderId)).toEqual([11]);
    });
    it('leest de kleine taken terug op volgorde, elk op zijn dag, met de tijd of leeg', () => {
        const rij = (id: number, nr: number, dagen: number, duration_min: number | null): KlusRij => ({ id, text: `Proef 1: stap ${nr}`, dagen, status: 'planned', duration_min, batch_key: stapSleutel(klusSleutel(1, '2027-01-07'), nr) });
        const uit = lopendeKlussen([order(1)], [rij(5, 10, 1, null), rij(6, 2, 1, 45), rij(7, 1, 2, 0)]);
        expect(uit.map((k) => [k.nr, k.dag, k.minuten])).toEqual([[1, '2027-01-05', null], [2, '2027-01-06', 45], [10, '2027-01-06', null]]);
        expect(uit[0]).toMatchObject({ orderId: 1, ophaaldag: '2027-01-07' });
        expect(isKantoorTaak(stapSleutel(klusSleutel(1, '2027-01-07'), 1))).toBe(true);
    });
    it('het filter pakt de klus en zijn kleine taken, niet die van bestelling 11', () => {
        expect(klusFilter(1, '2027-01-07')).toBe('batch_key.eq."bestelling:1:2027-01-07",batch_key.like."bestelling:1:2027-01-07:*"');
    });
});

describe('opdrachten voorbereiden', () => {
    const e = (id: number, date: string, guests: number | null = 40) => ({ id, name: `Proeffeest ${id}`, date, guests });
    const t = (event_id: number, qty_source: string, over = {}) => ({ event_id, qty_source, status: 'planned', batch_key: null, ...over });
    it('ziet wat er al uit de gerechten gemaakt is en wat hij er zelf bij zette', () => {
        const uit = weekOpdrachten([e(2, '2027-01-09'), e(1, '2027-01-08', 0), e(3, '2027-01-10')], [t(1, 'server_recipe'), t(1, 'server_recipe', { status: 'done' }), t(1, 'manual'), t(2, 'server_recipe', { status: 'skipped' }), t(2, 'manual', { batch_key: 'bestelling:9:2027-01-09' }), t(3, 'manual')]);
        expect(uit.map((o) => [o.id, o.taken, o.eigen, o.gasten, nogVoorbereiden(o)])).toEqual([[1, 2, 1, null, false], [2, 0, 0, 40, true], [3, 0, 1, 40, false]]);
    });
});

describe('allergieën navragen', () => {
    it('vraagt het bij een groep waar niets bekend is', () => {
        const [v] = allergieVragen([order(1)], [], MA);
        expect(v).toMatchObject({ orderId: 1, naam: 'Proef 1', dag: '2027-01-07', wat: '8× Gourmetschaal basis', hoe: 'mail', gevraagd: null });
    });
    it('niet als er al iets bekend is, in het vak of in de opmerking', () => {
        expect(allergieVragen([order(1, { wensen: { ...GEEN, allergenen: ['noten'] } }), order(2, { wensen: { ...GEEN, glutenvrij: 2 } }), order(3, { opmerking: 'Eén persoon met notenallergie' })], [], MA)).toEqual([]);
    });
    it('een allergeen in een productnaam is geen antwoord van de klant, in de toelichting wel', () => {
        for (const naam of ['Zalmschaal met sesam', 'Kerstbox: zalm met sesam']) {
            expect(allergieVragen([order(1, { opmerking: `12× ${naam}: prijs volgt` }, [regel({ naam: `${naam} (prijs volgt)`, aantal: 12 })])], [], MA)).toHaveLength(1);
        }
        expect(allergieVragen([order(1, { opmerking: '1× notenallergie: tafel 2' })], [], MA)).toEqual([]);
        expect(allergieVragen([order(1, { opmerking: '12× Zalmschaal: zonder noten' }), order(2, { opmerking: '12× Zalmschaal: prijs volgt\nLet op: sesamallergie' })], [], MA)).toEqual([]);
    });
    it('niet bij een los product, drank of iets dat al weg is', () => {
        expect(allergieVragen([order(1, {}, [regel({ aantal: 1 })]), order(2, {}, [regel({ alcohol: true })]), order(3, {}, [regel({ opgehaald_at: '2027-01-04T10:00:00Z' })])], [], MA)).toEqual([]);
    });
    it('zonder mail bellen, zonder allebei zegt het dat', () => {
        const v = allergieVragen([order(1, { contact_email: null, contact_telefoon: '0600000000' }), order(2, { contact_email: ' ', contact_telefoon: null })], [], MA);
        expect(v.map((x) => x.hoe)).toEqual(['bel', 'niets']);
    });
    it('onthoudt dat het gevraagd is en zet die achteraan', () => {
        const taak: KlusRij = { id: 3, text: 'x', dagen: null, status: 'done', batch_key: allergieSleutel(1), completed_at: '2027-01-03T23:30:00Z' };
        expect(allergieVragen([order(1), order(2)], [taak], MA).map((v) => [v.orderId, v.gevraagd])).toEqual([[2, null], [1, '2027-01-04']]);
    });
    it('kijkt twee weken vooruit', () => {
        expect(allergieVragen([order(1, {}, [regel({ klaar_op: '2027-01-18' })]), order(2, {}, [regel({ klaar_op: '2027-01-19' })])], [], MA).map((v) => v.orderId)).toEqual([1]);
    });
    it('schrijft een korte vraag zonder iets te beloven', () => {
        const m = allergieMail({ dag: '2027-01-07', wat: '8× Gourmetschaal basis' }, 'Mathijs');
        expect(m.onderwerp).toBe('Je bestelling voor donderdag 7 januari: allergieën?');
        expect(m.tekst).toBe('Hoi,\n\nDonderdag 7 januari staat dit voor je klaar: 8× Gourmetschaal basis.\n\nIs er iemand met een allergie, of iets wat iemand niet eet? Laat het even weten, dan kijken we wat we kunnen doen.\n\nGroet,\nMathijs');
    });
});

describe('bijna op', () => {
    const p = (id: string, voorraad: number, eenheid: 'stuk' | 'gram' = 'stuk') => ({ id, naam: id, eenheid, voorraad, bestel_handmatig: null });
    const NU = new Date('2027-01-04T09:00:00Z');
    it('rekent met wat er per week echt weggaat', () => {
        const uit = bijnaOp([p('saus', 5), p('bier', 40)], [{ winkel_product_id: 'saus', hoeveelheid: -40 }, { winkel_product_id: 'bier', hoeveelheid: -40 }], '2026-12-01', NU);
        expect(uit).toEqual([{ productId: 'saus', naam: 'saus', eenheid: 'stuk', voorraad: 5, perWeek: 10, dagen: 3, voorstel: 15 }]);
    });
    it('korter dan vier weken bijgehouden: dan telt die kortere tijd', () => {
        expect(bijnaOp([p('saus', 5)], [{ winkel_product_id: 'saus', hoeveelheid: -20 }], '2026-12-21', NU)[0]).toMatchObject({ perWeek: 10 });
    });
    it('minder dan een week cijfers is te weinig om iets te zeggen', () => {
        expect(bijnaOp([p('saus', 1)], [{ winkel_product_id: 'saus', hoeveelheid: -20 }], '2026-12-30', NU)).toEqual([]);
        expect(bijnaOp([p('saus', 1)], [], null, NU)).toEqual([]);
    });
    it('staat het al op de bestellijst, dan niet nog eens', () => {
        expect(bijnaOp([{ ...p('saus', 1), bestel_handmatig: 12 }], [{ winkel_product_id: 'saus', hoeveelheid: -40 }], '2026-12-01', NU)).toEqual([]);
    });
});

describe('de stappen', () => {
    it('telt per stap wat er nog open is', () => {
        const s = weekstappen({ voorstellen: 3, verdeeld: 2, teBestellen: 0, bijnaOp: 1, allergie: 0 });
        expect(s.map((x) => [x.id, x.open])).toEqual([['klussen', 3], ['opdrachten', 0], ['bestellen', 0], ['aanvullen', 1], ['allergie', 0]]);
        expect(s[0].zin).toBe('3 bestellingen nog verdelen');
        expect(s[2].zin).toBe('Niets te bestellen');
        expect(s[4].zin).toBe('Alles bekend of gevraagd');
    });
    it('opdrachten: zonder voorbereiding, voorbereid, en niet te lezen', () => {
        const t = { voorstellen: 0, verdeeld: 0, teBestellen: 0, bijnaOp: 0, allergie: 0 }, s = (over: object, niet?: ReadonlySet<'opdrachten'>) => weekstappen({ ...t, ...over }, niet)[1];
        expect([s({ opdrachten: 1, voorbereid: 1 }).zin, s({ voorbereid: 2 }).zin, s({}).zin]).toEqual(['1 opdracht zonder voorbereiding', '2 opdrachten voorbereid', 'Geen opdrachten de komende twee weken']);
        expect(s({ opdrachten: 0 }, new Set(['opdrachten'] as const))).toMatchObject({ open: 0, onbekend: true, zin: 'Kon niet gelezen worden' });
    });
    it('alles verdeeld is iets anders dan niets te maken', () => {
        expect(weekstappen({ voorstellen: 0, verdeeld: 2, teBestellen: 0, bijnaOp: 0, allergie: 0 })[0].zin).toBe('2 klussen verdeeld');
        expect(weekstappen({ voorstellen: 0, verdeeld: 0, teBestellen: 0, bijnaOp: 0, allergie: 0 })[0].zin).toBe('Niets te maken deze week');
    });
});

describe('klussen van bestellingen die nog komen', () => {
    const klus = (id: number, orderId: number, ophaaldag: string): KlusRij => ({ id, text: `Proef ${orderId}`, dagen: 1, status: 'planned', batch_key: klusSleutel(orderId, ophaaldag) });
    it('is de bestelling opgehaald, verzet of geannuleerd, dan is de klus er niet meer', () => {
        const taken = [klus(1, 1, '2027-01-07'), klus(2, 2, '2027-01-02'), klus(3, 1, '2027-01-08')];
        expect(lopendeKlussen([order(1)], taken).map((k) => k.id)).toEqual([1]);
        /* Vandaag al meegenomen: dan hoeft de klus ook niet meer. */
        expect(lopendeKlussen([order(1, {}, [regel({ opgehaald_at: '2027-01-07T10:00:00Z' })])], taken)).toEqual([]);
    });
    it('een klus hoort niet bij een event: zo duikt hij niet op tussen de voorbereiding van een feest', () => {
        expect(klusVoorstellen([order(1)], [], MA)[0]).not.toHaveProperty('eventId');
    });
    it('herkent de taken van het kantoor aan hun sleutel', () => {
        expect([klusSleutel(1, '2027-01-07'), allergieSleutel(1), 'bestelronde:3:2027-01-05', 'gerecht:12', null, undefined].map(isKantoorTaak)).toEqual([true, true, true, false, false, false]);
    });
});

describe('een stap is pas klaar als we het weten', () => {
    const niets = { voorstellen: 0, verdeeld: 0, teBestellen: 0, bijnaOp: 0, allergie: 0 };
    it('was de bron niet te lezen, dan staat er geen vinkje', () => {
        const s = weekstappen(niets, new Set(['bestellen', 'aanvullen']));
        expect(s.map((x) => [x.id, x.onbekend ?? false, x.zin])).toEqual([
            ['klussen', false, 'Niets te maken deze week'], ['opdrachten', false, 'Geen opdrachten de komende twee weken'], ['bestellen', true, 'Kon niet gelezen worden'],
            ['aanvullen', true, 'Kon niet gelezen worden'], ['allergie', false, 'Alles bekend of gevraagd'],
        ]);
    });
    it('ingrediënten zonder koppeling: het voorstel is niet compleet, dus bestellen is niet klaar', () => {
        expect(weekstappen({ ...niets, ongekoppeld: 3 })[2]).toMatchObject({ open: 1, zin: '3 ingrediënten niet gekoppeld: het voorstel is niet compleet' });
        expect(weekstappen({ ...niets, teBestellen: 2, ongekoppeld: 1 })[2]).toMatchObject({ open: 2, zin: '2 voorstellen nakijken, 1 ingrediënt niet gekoppeld' });
    });
});
