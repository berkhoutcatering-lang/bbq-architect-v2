import { describe, expect, it } from 'vitest';
import { FOUT_ONLEESBAAR, FOUT_VORM, leesSouschefAntwoord, MAX_IDEEEN, souschefInvoer, type SouschefBekend } from './souschefAntwoord';
import type { Bouwsteen, Grondstof, Product } from './rekenen';

const bekend: SouschefBekend = {
    grondstofIds: new Set(['g-kip', 'g-gehakt']),
    bouwsteenIds: new Set(['b-ketjap', 'b-spek']),
    bestaandeNamen: ['Kipdij ketjap'],
};

function idee(over: Record<string, unknown> = {}) {
    return {
        naam: 'Kipdij spek', tak: 'plus', grondstof_id: 'g-kip', gram_rauw: 100,
        bouwstenen: [{ bouwsteen_id: 'b-spek', aantal: 1 }],
        seconden_per_stuk: 30, prijs_incl_cents: 275, thuis_bereiden: 'Pan, oven', waarom: 'Spek maakt het feestelijk.',
        nieuwe_bouwsteen: null, ...over,
    };
}
const json = (ideeen: unknown[], advies = 'Doen.') => JSON.stringify({ advies, ideeen });

describe('leesSouschefAntwoord', () => {
    it('leest een net antwoord', () => {
        const r = leesSouschefAntwoord(json([idee()]), bekend);
        expect(r).toEqual({
            ok: true, advies: 'Doen.', weggelaten: 0,
            ideeen: [{
                naam: 'Kipdij spek', tak: 'plus', grondstof_id: 'g-kip', gram_rauw: 100,
                bouwstenen: [{ bouwsteen_id: 'b-spek', aantal: 1 }],
                seconden_per_stuk: 30, prijs_incl_cents: 275, thuis_bereiden: 'Pan, oven', waarom: 'Spek maakt het feestelijk.',
                nieuwe_bouwsteen: null,
            }],
        });
    });

    it('geeft een nette melding bij tekst die geen JSON is', () => {
        expect(leesSouschefAntwoord('Sorry, dat weet ik niet.', bekend)).toEqual({ ok: false, fout: FOUT_ONLEESBAAR });
        expect(leesSouschefAntwoord('', bekend)).toEqual({ ok: false, fout: FOUT_ONLEESBAAR });
    });

    it('geeft een nette melding bij een halverwege afgekapt antwoord', () => {
        const heel = json([idee(), idee({ naam: 'Slavink ketjap' })]);
        const afgekapt = heel.slice(0, heel.length - 60);
        expect(leesSouschefAntwoord(afgekapt, bekend)).toEqual({ ok: false, fout: FOUT_ONLEESBAAR });
    });

    it('geeft een nette melding als de vorm niet klopt', () => {
        expect(leesSouschefAntwoord('{"advies": 12, "ideeen": "geen"}', bekend)).toEqual({ ok: false, fout: FOUT_VORM });
        expect(leesSouschefAntwoord('{"advies": "x", "ideeen": {"naam": "y"}}', bekend)).toEqual({ ok: false, fout: FOUT_VORM });
    });

    it('verdraagt een markdown-hek en een zin eromheen', () => {
        const r = leesSouschefAntwoord('Hier is het:\n```json\n' + json([idee()]) + '\n```\nSucces!', bekend);
        expect(r.ok && r.ideeen.map((i) => i.naam)).toEqual(['Kipdij spek']);
    });

    it('laat een idee met een verzonnen grondstof weg', () => {
        const r = leesSouschefAntwoord(json([idee({ naam: 'Lamsrack', grondstof_id: 'g-verzonnen' }), idee()]), bekend);
        expect(r.ok && r.ideeen.map((i) => i.naam)).toEqual(['Kipdij spek']);
        expect(r.ok && r.weggelaten).toBe(1);
    });

    it('haalt een verzonnen bouwsteen uit het idee, de rest blijft', () => {
        const r = leesSouschefAntwoord(json([idee({ bouwstenen: [{ bouwsteen_id: 'b-verzonnen', aantal: 1 }, { bouwsteen_id: 'b-spek', aantal: 2 }] })]), bekend);
        expect(r.ok && r.ideeen[0].bouwstenen).toEqual([{ bouwsteen_id: 'b-spek', aantal: 2 }]);
        expect(r.ok && r.weggelaten).toBe(0);
    });

    it('telt dezelfde bouwsteen samen tot één regel, hooguit 10', () => {
        const r = leesSouschefAntwoord(json([idee({ bouwstenen: [{ bouwsteen_id: 'b-spek', aantal: 1 }, { bouwsteen_id: 'b-spek', aantal: 1 }] })]), bekend);
        expect(r.ok && r.ideeen[0].bouwstenen).toEqual([{ bouwsteen_id: 'b-spek', aantal: 2 }]);
        const veel = leesSouschefAntwoord(json([idee({ bouwstenen: [{ bouwsteen_id: 'b-spek', aantal: 8 }, { bouwsteen_id: 'b-spek', aantal: 8 }] })]), bekend);
        expect(veel.ok && veel.ideeen[0].bouwstenen).toEqual([{ bouwsteen_id: 'b-spek', aantal: 10 }]);
    });

    it('laat een product weg dat er al is, ook met andere hoofdletters, en dubbele ideeën', () => {
        const r = leesSouschefAntwoord(json([idee({ naam: 'KIPDIJ KETJAP' }), idee(), idee({ naam: ' kipdij spek ' })]), bekend);
        expect(r.ok && r.ideeen.map((i) => i.naam)).toEqual(['Kipdij spek']);
        expect(r.ok && r.weggelaten).toBe(2);
    });

    it('laat een idee weg met onmogelijke getallen of een onbekende tak', () => {
        const r = leesSouschefAntwoord(json([
            idee({ naam: 'Te licht', gram_rauw: 0 }),
            idee({ naam: 'Gratis', prijs_incl_cents: 0 }),
            idee({ naam: 'Vreemde tak', tak: 'luxe' }),
            idee({ naam: 'Zonder naam', grondstof_id: undefined }),
            idee(),
        ]), bekend);
        expect(r.ok && r.ideeen.map((i) => i.naam)).toEqual(['Kipdij spek']);
        expect(r.ok && r.weggelaten).toBe(4);
    });

    it('houdt het bij zes ideeën', () => {
        const veel = Array.from({ length: 9 }, (_, n) => idee({ naam: `Idee ${n + 1}` }));
        const r = leesSouschefAntwoord(json(veel), bekend);
        expect(r.ok && r.ideeen).toHaveLength(MAX_IDEEEN);
        expect(r.ok && r.weggelaten).toBe(3);
    });

    it('een vraag zonder ideeën geeft alleen advies', () => {
        expect(leesSouschefAntwoord(json([], '  Verhoog de prijs van de slavink.  '), bekend)).toEqual({ ok: true, advies: 'Verhoog de prijs van de slavink.', ideeen: [], weggelaten: 0 });
    });

    it('maakt van een lege nieuwe bouwsteen niets', () => {
        const r = leesSouschefAntwoord(json([idee({ nieuwe_bouwsteen: '  ' }), idee({ naam: 'Gehakt mosterd', grondstof_id: 'g-gehakt', nieuwe_bouwsteen: ' Mosterdmarinade ' })]), bekend);
        expect(r.ok && r.ideeen.map((i) => i.nieuwe_bouwsteen)).toEqual([null, 'Mosterdmarinade']);
    });
});

describe('souschefInvoer', () => {
    const grondstof = (over: Partial<Grondstof>): Grondstof => ({ id: 'g1', naam: 'Kipdij', leverancier: 'Bidfood', prijs_per_kg_cents: 600, prijs_datum: null, notitie: null, actief: true, supplier_product_id: null, ...over });
    const bouwsteen = (over: Partial<Bouwsteen>): Bouwsteen => ({ id: 'b1', naam: 'Ketjapmarinade', soort: 'smaak', kosten_per_stuk_cents: 8, herkomst: 'zelf', notitie: null, actief: true, ...over });
    const product = (over: Partial<Product>): Product => ({
        id: 'p1', naam: 'Kipdij ketjap', tak: 'basis', status: 'actief', grondstof_id: 'g1', gram_rauw: 100, verpakking_cents: 2,
        prijs_incl_cents: 175, btw_pct: 9, seconden_per_stuk: 15, thuis_bereiden: 'Pan', notitie: null, bron: 'zelf',
        bouwstenen: [{ bouwsteen_id: 'b1', aantal: 1 }], ...over,
    } as Product);

    it('geeft de uitgerekende kostprijs en marge mee', () => {
        // 100 g à € 6,00/kg = 60 ct + 8 ct marinade + 2 ct verpakking = 70 ct; € 1,75 incl. 9% = 160,55 ct ex; marge 56,4%
        const uit = souschefInvoer({ grondstoffen: [grondstof({})], bouwstenen: [bouwsteen({})], producten: [product({})] });
        expect(uit.PRODUCTEN).toEqual([{
            naam: 'Kipdij ketjap', tak: 'basis', status: 'actief', grondstof: 'Kipdij', gram_rauw: 100, bouwstenen: ['Ketjapmarinade'],
            seconden_per_stuk: 15, prijs_incl: 1.75, kostprijs_ex_btw: 0.7, marge_pct: 56.4, minimale_marge_pct: 50, haalt_marge: true, prijs_incl_nodig: null,
        }]);
    });

    it('zegt vanaf welke prijs het klopt als de marge niet gehaald wordt', () => {
        // kostprijs 70 ct, plus vraagt 55%: 70 / 0,45 = 155,56 ex → 169,56 incl → afgerond op 5 ct omhoog = € 1,70
        const uit = souschefInvoer({ grondstoffen: [grondstof({})], bouwstenen: [bouwsteen({})], producten: [product({ tak: 'plus', prijs_incl_cents: 150 })] });
        expect(uit.PRODUCTEN[0]).toMatchObject({ marge_pct: 49.1, minimale_marge_pct: 55, haalt_marge: false, prijs_incl_nodig: 1.7 });
    });

    it('laat alleen actieve grondstoffen en bouwstenen kiezen en slaat gestopte producten over', () => {
        const uit = souschefInvoer({
            grondstoffen: [grondstof({}), grondstof({ id: 'g2', naam: 'Oud', actief: false })],
            bouwstenen: [bouwsteen({}), bouwsteen({ id: 'b2', naam: 'Weg', actief: false })],
            producten: [product({}), product({ id: 'p2', naam: 'Gestopt', status: 'gestopt' })],
        });
        expect(uit.GRONDSTOFFEN).toEqual([{ id: 'g1', naam: 'Kipdij', leverancier: 'Bidfood', prijs_per_kg_ex_btw: 6 }]);
        expect(uit.BOUWSTENEN).toEqual([{ id: 'b1', naam: 'Ketjapmarinade', soort: 'smaak', kosten_per_stuk_ex_btw: 0.08 }]);
        expect(uit.PRODUCTEN.map((p) => p.naam)).toEqual(['Kipdij ketjap']);
    });

    it('een product zonder prijs heeft geen marge en haalt hem dus niet', () => {
        const uit = souschefInvoer({ grondstoffen: [grondstof({})], bouwstenen: [], producten: [product({ prijs_incl_cents: 0, bouwstenen: [] })] });
        expect(uit.PRODUCTEN[0]).toMatchObject({ marge_pct: null, haalt_marge: false });
    });
});
