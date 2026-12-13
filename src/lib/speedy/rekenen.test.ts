import { describe, expect, it } from 'vitest';
import { dagOverzicht, kiloTekst, kostprijs, prijsVoorMarge, rekenPlan, schermRegels, telVerkocht, toets, uitDeVriezer, vorigeWeek, type Bouwsteen, type Grondstof, type Product } from './rekenen';

const gehakt: Grondstof = { id: 'g1', naam: 'Gehakt 70/30', leverancier: 'Kroon', prijs_per_kg_cents: 445, prijs_datum: null, notitie: null, actief: true };
const spek: Bouwsteen = { id: 'b1', naam: 'Spek', soort: 'wikkel', kosten_per_stuk_cents: 10, herkomst: 'zelf', notitie: null, actief: true };
const bbq: Bouwsteen = { id: 'b2', naam: 'BBQ', soort: 'smaak', kosten_per_stuk_cents: 6, herkomst: 'zelf', notitie: null, actief: true };

const slavink: Product = {
    id: 'p1', naam: 'Slavink BBQ', tak: 'basis', status: 'actief', grondstof_id: 'g1', gram_rauw: 80,
    verpakking_cents: 5, prijs_incl_cents: 150, btw_pct: 9, seconden_per_stuk: 20, thuis_bereiden: null, notitie: null, bron: 'zelf', artikel_id: null,
    bouwstenen: [{ bouwsteen_id: 'b1', aantal: 1 }, { bouwsteen_id: 'b2', aantal: 1 }],
};

const G = new Map([[gehakt.id, gehakt]]);
const B = new Map([[spek.id, spek], [bbq.id, bbq]]);

describe('kostprijs', () => {
    it('telt grondstof, bouwstenen en verpakking op', () => {
        const k = kostprijs(slavink, G, B);
        expect(k.grondstof_cents).toBeCloseTo(35.6, 5);
        expect(k.bouwstenen_cents).toBe(16);
        expect(k.totaal_cents).toBeCloseTo(56.6, 5);
        expect(k.prijs_ex_cents).toBeCloseTo(137.61, 1);
        expect(k.marge).toBeCloseTo(0.5887, 3);
    });

    it('rekent arbeid apart', () => {
        const k = kostprijs(slavink, G, B, 1500);
        expect(k.arbeid_cents).toBeCloseTo(8.33, 1);
        expect(k.winst_na_arbeid_cents).toBeCloseTo(k.winst_cents - k.arbeid_cents, 5);
    });

    it('een aantal van 2 telt de bouwsteen dubbel', () => {
        const k = kostprijs({ ...slavink, bouwstenen: [{ bouwsteen_id: 'b1', aantal: 2 }] }, G, B);
        expect(k.bouwstenen_cents).toBe(20);
    });
});

describe('prijsVoorMarge', () => {
    it('rondt naar boven af op 5 cent', () => {
        expect(prijsVoorMarge(60, 0.5)).toBe(135);
        expect(prijsVoorMarge(61, 0.5) % 5).toBe(0);
    });
});

describe('toets', () => {
    it('slavink van 80 g valt binnen de regels', () => {
        const k = kostprijs(slavink, G, B);
        const t = toets(slavink, k, new Set(['g1']), new Set(['b1', 'b2']));
        expect(t.every((r) => r.ok)).toBe(true);
    });

    it('meldt te lage marge met de prijs die wel klopt', () => {
        const duur = { ...slavink, prijs_incl_cents: 90 };
        const t = toets(duur, kostprijs(duur, G, B), new Set(['g1']), new Set(['b1', 'b2']));
        const marge = t.find((r) => r.melding.startsWith('Marge'));
        expect(marge?.ok).toBe(false);
        expect(marge?.melding).toContain('Vanaf');
    });

    it('te traag en onbekende bouwsteen', () => {
        const traag = { ...slavink, seconden_per_stuk: 90, bouwstenen: [{ bouwsteen_id: 'weg', aantal: 1 }] };
        const t = toets(traag, kostprijs(traag, G, B), new Set(['g1']), new Set(['b1']));
        expect(t.filter((r) => !r.ok).length).toBe(2);
    });
});

describe('rekenPlan', () => {
    it('rekent kilo uit de vriezer, minuten en winst', () => {
        const u = rekenPlan([{ product_id: 'p1', stuks: 50 }], new Map([[slavink.id, slavink]]), G, B);
        expect(u.stuks).toBe(50);
        expect(u.uitVriezer[0]).toEqual({ grondstof_id: 'g1', naam: 'Gehakt 70/30', kg: 4 });
        expect(u.minuten).toBe(17);
        expect(u.omzet_incl_cents).toBe(7500);
        expect(u.bouwstenen.find((b) => b.bouwsteen_id === 'b1')?.porties).toBe(50);
    });

    it('slaat onbekende producten en nul stuks over', () => {
        const u = rekenPlan([{ product_id: 'x', stuks: 10 }, { product_id: 'p1', stuks: 0 }], new Map([[slavink.id, slavink]]), G, B);
        expect(u.stuks).toBe(0);
        expect(u.uitVriezer).toEqual([]);
    });
});

describe('telVerkocht', () => {
    it('telt per artikel en trekt een tegenbon eraf', () => {
        const v = telVerkocht([
            { artikel_id: 'a1', aantal: 3 },
            { artikel_id: 'a1', aantal: '2' },
            { artikel_id: 'a1', aantal: -1 },
            { artikel_id: 'a2', aantal: 4 },
        ]);
        expect(v.get('a1')).toBe(4);
        expect(v.get('a2')).toBe(4);
    });

    it('slaat regels zonder artikel of zonder aantal over', () => {
        const v = telVerkocht([{ artikel_id: null, aantal: 5 }, { artikel_id: 'a1', aantal: null }, { artikel_id: 'a1', aantal: 'x' }]);
        expect(v.size).toBe(1);
        expect(v.get('a1')).toBe(0);
    });
});

describe('dagplan voor Vandaag en het keukenscherm', () => {
    const kip: Grondstof = { id: 'g2', naam: 'Kipdij', leverancier: 'Hummel', prijs_per_kg_cents: 593, prijs_datum: null, notitie: null, actief: true };
    const kipdij: Product = { ...slavink, id: 'p2', naam: 'Kipdij ketjap', grondstof_id: 'g2', gram_rauw: 105, bouwstenen: [] };
    const P = new Map([[slavink.id, slavink], [kipdij.id, kipdij]]);
    const GG = new Map([[gehakt.id, gehakt], [kip.id, kip]]);
    const plan = [
        { id: 'a', datum: '2026-12-14', product_id: 'p1', stuks: 30, gemaakt: 30 },
        { id: 'b', datum: '2026-12-14', product_id: 'p2', stuks: 20, gemaakt: 5 },
        { id: 'c', datum: '2026-12-15', product_id: 'p1', stuks: 50, gemaakt: 0 },
        { id: 'd', datum: '2026-12-15', product_id: 'p2', stuks: 40, gemaakt: 0 },
        { id: 'e', datum: '2026-12-15', product_id: 'weg', stuks: 10, gemaakt: 0 },
    ];

    it('uitDeVriezer telt kilo per grondstof, grootste eerst', () => {
        expect(uitDeVriezer([{ product_id: 'p1', stuks: 50 }, { product_id: 'p2', stuks: 40 }], P, GG)).toEqual([
            { grondstof_id: 'g2', naam: 'Kipdij', kg: 4.2 },
            { grondstof_id: 'g1', naam: 'Gehakt 70/30', kg: 4 },
        ]);
    });

    it('dagOverzicht: vandaag maken met wat klaar is onderaan, en de vriezer voor morgen', () => {
        const o = dagOverzicht(plan, P, GG, '2026-12-14', '2026-12-15');
        expect(o.maken.map((r) => [r.naam, r.klaar])).toEqual([['Kipdij ketjap', false], ['Slavink BBQ', true]]);
        expect(o.makenStuks).toBe(50);
        expect(o.makenGemaakt).toBe(35);
        expect(o.morgenStuks).toBe(90);
        expect(o.uitVriezer[0]).toEqual({ grondstof_id: 'g2', naam: 'Kipdij', kg: 4.2 });
    });

    it('meer gemaakt dan gepland telt niet dubbel mee', () => {
        const o = dagOverzicht([{ id: 'a', datum: '2026-12-14', product_id: 'p1', stuks: 30, gemaakt: 45 }], P, GG, '2026-12-14', '2026-12-15');
        expect(o.makenGemaakt).toBe(30);
        expect(o.maken[0].klaar).toBe(true);
    });

    it('schermRegels geeft twee regels tekst, of niets als er niets staat', () => {
        const r = schermRegels(dagOverzicht(plan, P, GG, '2026-12-14', '2026-12-15'));
        expect(r.maken).toEqual({ kop: 'Vandaag maken: nog 15 van 50 stuks', detail: 'Kipdij ketjap 15' });
        expect(r.uitVriezer).toEqual({ kop: 'Uit de vriezer voor morgen (90 stuks)', detail: '4,2 kg kipdij · 4,0 kg gehakt 70/30' });
        expect(schermRegels(dagOverzicht([], P, GG, '2026-12-14', '2026-12-15'))).toEqual({ maken: null, uitVriezer: null });
        const klaar = schermRegels(dagOverzicht([plan[0]], P, GG, '2026-12-14', '2026-12-15'));
        expect(klaar.maken).toEqual({ kop: 'Vandaag maken: alle 30 stuks zijn klaar', detail: null });
    });

    it('schermRegels noemt hooguit een paar producten en telt de rest', () => {
        const veel = ['p1', 'p2'].map((id, n) => ({ id: `v${n}`, datum: '2026-12-14', product_id: id, stuks: 10, gemaakt: 0 }));
        const r = schermRegels(dagOverzicht(veel, P, GG, '2026-12-14', '2026-12-15'), 1);
        expect(r.maken?.detail).toMatch(/ 10 · en nog 1$/);
    });

    it('kiloTekst schrijft onder de kilo in grammen', () => {
        expect(kiloTekst(0.8)).toBe('800 g');
        expect(kiloTekst(2.44)).toBe('2,4 kg');
    });

    it('vorigeWeek neemt alleen producten over die nog meedoen', () => {
        expect(vorigeWeek(plan, '2026-12-15', new Set(['p1', 'p2']))).toEqual({ p1: 50, p2: 40 });
        expect(vorigeWeek(plan, '2026-12-15', new Set(['p2']))).toEqual({ p2: 40 });
        expect(vorigeWeek(plan, '2026-12-01', new Set(['p1']))).toEqual({});
    });
});
