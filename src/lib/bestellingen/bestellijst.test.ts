import { describe, expect, it } from 'vitest';
import { bestelzin, bouwBestellijst, geldTekst, inBeeld, kort, venster, type BestelOrderRij, type BestelRegelRij } from './bestellijst';

const VANDAAG = '2026-12-29';
const MORGEN = '2026-12-30';

const regel = (extra: Partial<BestelRegelRij> = {}): BestelRegelRij => ({
    id: 1, naam: 'Borrelplank', aantal: 1, toelichting: null, klaar_op: VANDAAG, prijs_volgt: false,
    klaargezet_at: null, opgehaald_at: null, alcohol: false, winkel_momenten: { van: null, tot: null, groep: 'op-maat' }, ...extra,
});
const order = (id: number, extra: Partial<BestelOrderRij> = {}): BestelOrderRij => ({
    id, nummer: `HB-${id}`, status: 'betaald', contact_naam: `Proefklant ${id}`, contact_telefoon: null, opmerking: null, wensen: null,
    betaalwijze: 'bij_afhalen', betaalmethode: 'bij_afhalen', leverwijze: 'afhalen', bron: 'telefoon', totaal_cents: 4500, rest_cents: 4500,
    rest_betaald_at: null, leeftijd_geweigerd_at: null, winkel_order_regels: [regel({ id: id * 10 })], ...extra,
});
const lijst = (...o: BestelOrderRij[]) => bouwBestellijst(o, VANDAAG);
const alle = (...o: BestelOrderRij[]) => { const l = lijst(...o); return [...l.eerder, ...l.dagen.flatMap((d) => d.bestellingen)]; };

describe('bouwBestellijst: dagen', () => {
    it('vandaag en morgen staan open, de rest is later', () => {
        const l = lijst(order(1), order(2, { winkel_order_regels: [regel({ klaar_op: MORGEN })] }), order(3, { winkel_order_regels: [regel({ klaar_op: '2027-01-09' })] }));
        expect(l.dagen.map((d) => [d.dag, d.open])).toEqual([[VANDAAG, true], [MORGEN, true], ['2027-01-09', false]]);
        expect(l.later).toBe(1);
    });
    it('vandaag en morgen staan er altijd, ook als er niets is', () => {
        expect(lijst().dagen.map((d) => [d.dag, d.bestellingen.length])).toEqual([[VANDAAG, 0], [MORGEN, 0]]);
    });
    it('vandaag en morgen leeg: de eerste dag met bestellingen staat ook open', () => {
        const l = lijst(order(1, { winkel_order_regels: [regel({ klaar_op: '2027-01-02' })] }), order(2, { winkel_order_regels: [regel({ klaar_op: '2027-01-09' })] }));
        expect(l.dagen.filter((d) => d.open).map((d) => d.dag)).toEqual([VANDAAG, MORGEN, '2027-01-02']);
        expect(l.later).toBe(1);
    });
    it('van eerder alleen wat niet is opgehaald, de laatste dag eerst', () => {
        const l = lijst(
            order(1, { winkel_order_regels: [regel({ klaar_op: '2026-12-24' })] }),
            order(2, { winkel_order_regels: [regel({ klaar_op: '2026-12-26' })] }),
            order(3, { winkel_order_regels: [regel({ klaar_op: '2026-12-26', opgehaald_at: '2026-12-26T10:00:00Z' })] }),
        );
        expect(l.eerder.map((b) => b.orderId)).toEqual([2, 1]);
    });
    it('een bestelling met regels op twee dagen staat op beide dagen, met alleen de regels van die dag', () => {
        const [a, b] = alle(order(1, { winkel_order_regels: [regel({ id: 1, naam: 'Rollade' }), regel({ id: 2, naam: 'Salade', klaar_op: MORGEN })] }));
        expect([a!.regels.map((r) => r.tekst), b!.regels.map((r) => r.tekst)]).toEqual([['Rollade'], ['Salade']]);
        expect([a!.meerDagen, b!.meerDagen]).toEqual([true, true]);
        expect(a!.sleutel).not.toBe(b!.sleutel);
    });
});

describe('bouwBestellijst: wat telt mee', () => {
    it('een betaalde order en een bestelling van de kassa; al het andere is geen bestelling', () => {
        const statussen = ['betaald', 'bestelling', 'wacht', 'afgebroken', 'mislukt', 'verlopen', 'geannuleerd'];
        expect(alle(...statussen.map((status, i) => order(i + 1, { status }))).map((b) => b.orderId)).toEqual([1, 2]);
    });
    it('een kassabestelling gaat via de kassa: hier geen knoppen en geen tijd', () => {
        const [b] = alle(order(1, { status: 'bestelling', bron: 'toonbank' }));
        expect(b).toMatchObject({ viaKassa: true, tijdZelf: false });
    });
});

describe('bouwBestellijst: volgorde en stand', () => {
    it('op tijd, dan zonder tijd, dan wat al weg is', () => {
        const op = (van: string | null, extra: Partial<BestelRegelRij> = {}) => [regel({ winkel_momenten: { van, tot: null, groep: 'op-maat' }, ...extra })];
        const l = alle(
            order(1, { contact_naam: 'Zus', winkel_order_regels: op(null) }), order(2, { winkel_order_regels: op('16:00:00') }),
            order(3, { winkel_order_regels: op('09:30:00', { opgehaald_at: '2026-12-29T09:00:00Z' }) }),
            order(4, { winkel_order_regels: op('11:00:00') }), order(5, { contact_naam: 'Aad', winkel_order_regels: op(null) }),
        );
        expect(l.map((b) => [b.orderId, b.tijd])).toEqual([[4, '11:00'], [2, '16:00'], [5, ''], [1, ''], [3, '09:30']]);
    });
    it('een moment met een eindtijd toont van en tot', () => {
        expect(alle(order(1, { winkel_order_regels: [regel({ winkel_momenten: { van: '10:00:00', tot: '16:00:00', groep: 'kerst-box' } })] }))[0]!.tijd).toBe('10:00 tot 16:00');
    });
    it('de tijd is zelf te zetten bij een bestelling op maat, niet bij een vaste afhaaldag van de website', () => {
        const metGroep = (groep: string) => alle(order(1, { winkel_order_regels: [regel({ winkel_momenten: { van: null, tot: null, groep } })] }))[0]!.tijdZelf;
        expect([metGroep('op-maat'), metGroep('kerst-box')]).toEqual([true, false]);
    });
    it('telt wat er klaarstaat; de dag telt hele bestellingen', () => {
        const half = order(1, { winkel_order_regels: [regel({ id: 1, klaargezet_at: 'x' }), regel({ id: 2 })] });
        const heel = order(2, { winkel_order_regels: [regel({ id: 3, klaargezet_at: 'x' })] });
        const weg = order(3, { winkel_order_regels: [regel({ id: 4, opgehaald_at: 'x' })] });
        const dag = lijst(half, heel, weg).dagen[0]!;
        expect(dag.bestellingen.find((b) => b.orderId === 1)).toMatchObject({ klaar: 1, staatKlaar: false, opgehaald: false });
        expect(dag.bestellingen.find((b) => b.orderId === 2)).toMatchObject({ klaar: 1, staatKlaar: true });
        expect(dag.bestellingen.find((b) => b.orderId === 3)).toMatchObject({ staatKlaar: true, opgehaald: true });
        expect([dag.klaar, dag.bestellingen.length]).toEqual([2, 3]);
    });
    it('geen naam: het bestelnummer', () => {
        expect(alle(order(7, { contact_naam: '  ' }))[0]!.naam).toBe('HB-7');
    });
});

describe('allergieën en opmerking', () => {
    const wensen = { vegetarisch: 2, veganistisch: 0, glutenvrij: 1, allergenen: ['noten'], overig: ['geen olijven'] };
    it('allergie, glutenvrij en harde regels zijn let-op; vegetarisch is een gewone wens', () => {
        expect(alle(order(1, { wensen }))[0]).toMatchObject({ letOp: ['allergie: noten', '1 glutenvrij', 'geen olijven'], wensen: ['2 vegetarisch'] });
    });
    it('de opmerking van de klant staat er letterlijk bij', () => {
        expect(alle(order(1, { bron: 'website', opmerking: ' Mijn zoon mag geen pinda ' }))[0]!.opmerking).toBe('Mijn zoon mag geen pinda');
    });
});

describe('meer over een bestelling', () => {
    it('een aantal boven de één staat ervoor', () => {
        expect(alle(order(1, { winkel_order_regels: [regel({ aantal: 2, naam: 'Rollade' })] }))[0]!.regels[0]!.tekst).toBe('2× Rollade');
    });
    it('zonder opmerking staat de toelichting van de producten er', () => {
        expect(alle(order(1, { winkel_order_regels: [regel({ toelichting: '10 personen' }), regel({ id: 2, toelichting: 'zonder ui' })] }))[0]!.opmerking).toBe('10 personen\nzonder ui');
    });
    it('een allergie die alleen in de opmerking staat valt op; is hij al verwerkt, dan niet dubbel', () => {
        const leest = (extra: Partial<BestelOrderRij>) => alle(order(1, extra))[0]!.leesOpmerking;
        expect(leest({ opmerking: 'Mijn zoon mag geen pinda' })).toBe(true);
        expect(leest({ opmerking: 'Graag dun gesneden' })).toBe(false);
        expect(leest({ opmerking: 'allergie voor noten', wensen: { vegetarisch: 0, veganistisch: 0, glutenvrij: 0, allergenen: ['noten'], overig: [] } })).toBe(false);
    });
    it('wat open op het scherm staat hoeft niet ook in Mijn lijstje', () => {
        expect([...inBeeld(lijst(order(1), order(2, { winkel_order_regels: [regel({ klaar_op: '2027-01-09' })] })))]).toEqual([1]);
        expect(inBeeld(null).size).toBe(0);
    });
});

describe('geldTekst', () => {
    const geld = (extra: Partial<BestelOrderRij>) => geldTekst(order(1, extra)).replace(/\s/g, ' ');
    it('alles bij het ophalen', () => expect(geld({})).toBe('€ 45,00 bij ophalen'));
    it('een deel is online betaald', () => expect(geld({ betaalwijze: 'reservering', rest_cents: 4250 })).toBe('nog € 42,50 van € 45,00'));
    it('online betaald', () => expect(geld({ betaalwijze: 'volledig', betaalmethode: 'ideal', rest_cents: 0 })).toBe('€ 45,00 betaald'));
    it('aan de balie betaald', () => expect(geld({ rest_betaald_at: '2026-12-29T09:00:00Z' })).toBe('€ 45,00 betaald'));
    it('buiten de kassa om', () => expect(geld({ rest_cents: 0, betaalmethode: 'buiten_kassa' })).toBe('€ 45,00 op factuur of al betaald'));
    it('nog geen enkele prijs: geen bedrag verzinnen', () => {
        expect(geld({ totaal_cents: 0, rest_cents: 0, winkel_order_regels: [regel({ prijs_volgt: true })] })).toBe('prijs volgt');
    });
    it('een deel heeft een prijs', () => {
        expect(geld({ winkel_order_regels: [regel(), regel({ id: 2, prijs_volgt: true })] })).toBe('€ 45,00 bij ophalen, rest van de prijs volgt');
    });
    it('een kassabestelling wordt bij de kassa betaald', () => expect(geld({ status: 'bestelling', rest_cents: 0 })).toBe('€ 45,00 bij ophalen'));
});

describe('zondag en maandag', () => {
    const op = (id: number, dag: string) => order(id, { winkel_order_regels: [regel({ id: id * 10, klaar_op: dag })] });
    /* 2027-01-03 is een zondag; dinsdag en zaterdag in dezelfde week, en een week later. */
    const orders = [op(1, '2027-01-05'), op(2, '2027-01-09'), op(3, '2027-01-12')];
    it('zondag: alleen de eerste dag waarop iets staat, geen lege dagen', () => {
        const l = bouwBestellijst(orders, '2027-01-03', 'zondag');
        expect(l.dagen.map((d) => [d.dag, d.open])).toEqual([['2027-01-05', true], ['2027-01-09', false], ['2027-01-12', false]]);
        expect(l.later).toBe(2);
    });
    it('maandag: de hele week open, volgende week later', () => {
        const l = bouwBestellijst(orders, '2027-01-04', 'maandag');
        expect(l.dagen.map((d) => [d.dag, d.open])).toEqual([['2027-01-05', true], ['2027-01-09', true], ['2027-01-12', false]]);
        expect(l.later).toBe(1);
    });
    it('zonder bestellingen blijft vandaag en morgen staan, dan is te zien dat er niets is', () => {
        expect(bouwBestellijst([], '2027-01-03', 'zondag').dagen.map((d) => d.dag)).toEqual(['2027-01-03', '2027-01-04']);
    });
    it('staat er op zondag zelf iets, dan staat dat open', () => {
        const l = bouwBestellijst([op(4, '2027-01-03'), ...orders], '2027-01-03', 'zondag');
        expect(l.dagen.map((d) => [d.dag, d.open])[0]).toEqual(['2027-01-03', true]);
    });
});

describe('prijsNodig en bestelzin', () => {
    it('zonder prijs eerst de prijs, behalve als hij niet in de kassa wordt afgerekend', () => {
        const zonder = { totaal_cents: 0, rest_cents: 0, winkel_order_regels: [regel({ prijs_volgt: true })] };
        expect(alle(order(1, zonder), order(2, { ...zonder, betaalmethode: 'buiten_kassa' }), order(3)).map((b) => b.prijsNodig)).toEqual([true, false, false]);
    });
    it('zegt hoeveel er vandaag nog klaargezet moet worden', () => {
        const klaar = { winkel_order_regels: [regel({ klaargezet_at: 'x' })] };
        expect(bestelzin(lijst())).toBe('Geen bestellingen vandaag.');
        expect(bestelzin(lijst(order(1), order(2, klaar)))).toBe('2 bestellingen vandaag, 1 nog klaarzetten.');
        expect(bestelzin(lijst(order(2, klaar)))).toBe('1 bestelling vandaag, alles staat klaar.');
    });
});

describe('venster', () => {
    it('een week terug, zonder einde vooruit', () => {
        expect(venster(VANDAAG)).toEqual({ van: '2026-12-22' });
    });
});

describe('kort', () => {
    const r = (n: number) => Array.from({ length: n }, (_, i) => ({ tekst: `P${i + 1}` }));
    it('tot en met drie producten staat alles er; daarna twee en hoeveel er nog zijn', () => {
        expect([1, 3, 4, 7].map((n) => kort(r(n)))).toEqual([{ tekst: 'P1', rest: 0 }, { tekst: 'P1, P2, P3', rest: 0 }, { tekst: 'P1, P2', rest: 2 }, { tekst: 'P1, P2', rest: 5 }]);
    });
    it('een product met een dieet in de naam verdwijnt nooit achter de knop', () => {
        expect(kort([...r(3), { tekst: 'Glutenvrij stokbrood' }, { tekst: 'P5' }])).toEqual({ tekst: 'P1, P2, Glutenvrij stokbrood', rest: 2 });
    });
});
