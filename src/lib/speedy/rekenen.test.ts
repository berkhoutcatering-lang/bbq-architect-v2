import { describe, expect, it } from 'vitest';
import { kostprijs, margeKleur, opKleur, prijsVoorMarge, rekenPlan, toets, type Bouwsteen, type Grondstof, type Product } from './rekenen';

const gehakt: Grondstof = { id: 'g1', naam: 'Gehakt 70/30', leverancier: 'Kroon', prijs_per_kg_cents: 445, prijs_datum: null, notitie: null, actief: true };
const spek: Bouwsteen = { id: 'b1', naam: 'Spek', soort: 'wikkel', kosten_per_stuk_cents: 10, herkomst: 'zelf', notitie: null, actief: true };
const bbq: Bouwsteen = { id: 'b2', naam: 'BBQ', soort: 'smaak', kosten_per_stuk_cents: 6, herkomst: 'zelf', notitie: null, actief: true };

const slavink: Product = {
    id: 'p1', naam: 'Slavink BBQ', tak: 'basis', status: 'actief', grondstof_id: 'g1', gram_rauw: 80,
    verpakking_cents: 5, prijs_incl_cents: 150, btw_pct: 9, seconden_per_stuk: 20, thuis_bereiden: null, notitie: null, bron: 'zelf',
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

    it('rood is een waarschuwing en keurt niet af', () => {
        const duur = { ...slavink, prijs_incl_cents: 90 };
        const t = toets(duur, kostprijs(duur, G, B), new Set(['g1']), new Set(['b1', 'b2']));
        const marge = t.find((r) => r.kleur);
        expect(marge?.kleur).toBe('rood');
        expect(marge?.ok).toBe(true);
        expect(marge?.melding).toContain('waarschuwing');
        expect(t.every((r) => r.ok)).toBe(true);
    });

    it('48% is oranje en gewoon toegestaan', () => {
        const p = { ...slavink, prijs_incl_cents: 119 };
        const k = kostprijs(p, G, B);
        expect(Math.round((k.marge ?? 0) * 100)).toBe(48);
        expect(toets(p, k, new Set(['g1']), new Set(['b1', 'b2'])).find((r) => r.kleur)?.kleur).toBe('oranje');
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

describe('margeKleur', () => {
    it('kent zes kleuren: goud 62, zilver 55, groen 50, oranje 45, bijna rood 40, daaronder rood', () => {
        expect(margeKleur(0.62)).toBe('goud');
        expect(margeKleur(0.55)).toBe('zilver');
        expect(margeKleur(0.496)).toBe('groen');
        expect(margeKleur(0.48)).toBe('oranje');
        expect(margeKleur(0.4)).toBe('bijnarood');
        expect(margeKleur(0.35)).toBe('rood');
        expect(margeKleur(null)).toBe('rood');
    });

    it('sorteert goud eerst en binnen een kleur de hoogste marge', () => {
        expect([0.43, 0.6, 0.3, 0.52, 0.47, 0.7].sort((a, b) => opKleur(a, b))).toEqual([0.7, 0.6, 0.52, 0.47, 0.43, 0.3]);
    });
});
