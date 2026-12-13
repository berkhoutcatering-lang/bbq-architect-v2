import { describe, expect, it } from 'vitest';
import {
    dagOverzicht, instellingenVan, kiloprijsLeverancier, kiloTekst, kostprijs, pctNetOnder, prijsMeldingTekst, prijsVoorMarge, prijsWijzigingen, regelsVan, rekenPlan,
    schermRegels, STANDAARD_INSTELLINGEN, STANDAARD_REGELS, telVerkocht, toets, uitDeVriezer, vorigeWeek, type Bouwsteen, type Grondstof, type LeverancierProduct, type Product,
} from './rekenen';
import { supplierProductBaseCost } from '../supplierSync/recipeCost';

const gehakt: Grondstof = { id: 'g1', naam: 'Gehakt 70/30', leverancier: 'Kroon', prijs_per_kg_cents: 445, prijs_datum: null, notitie: null, actief: true, supplier_product_id: null };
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
    const kip: Grondstof = { id: 'g2', naam: 'Kipdij', leverancier: 'Hummel', prijs_per_kg_cents: 593, prijs_datum: null, notitie: null, actief: true, supplier_product_id: null };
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

describe('regelsVan', () => {
    it('zonder instellingen geldt de standaard', () => {
        expect(regelsVan(null)).toEqual(STANDAARD_REGELS);
        expect(regelsVan({})).toEqual(STANDAARD_REGELS);
        expect(instellingenVan(STANDAARD_REGELS)).toEqual(STANDAARD_INSTELLINGEN);
    });

    it('neemt het uurloon en de marge per tak van de organisatie over', () => {
        const r = regelsVan({ uurloon_cents: 1850, min_marge_pct: { basis: 45, plus: 60, smoker: 52, inkoop: 35 } });
        expect(r.uurloonCents).toBe(1850);
        expect(r.minMarge).toEqual({ basis: 0.45, plus: 0.6, smoker: 0.52, inkoop: 0.35 });
        expect(r.maxSeconden).toBe(STANDAARD_REGELS.maxSeconden);
        expect(instellingenVan(r)).toEqual({ uurloon_cents: 1850, min_marge_pct: { basis: 45, plus: 60, smoker: 52, inkoop: 35 } });
    });

    it('een waarde buiten de grenzen of van het verkeerde soort doet niet mee', () => {
        const r = regelsVan({ uurloon_cents: -5, min_marge_pct: { basis: 120, plus: '60' as unknown as number, smoker: Number.NaN } });
        expect(r).toEqual(STANDAARD_REGELS);
        expect(regelsVan({ uurloon_cents: 0, min_marge_pct: { basis: 0 } }).uurloonCents).toBe(0);
        expect(regelsVan({ min_marge_pct: { basis: 0 } }).minMarge.basis).toBe(0);
    });

    it('een hoger uurloon maakt de winst na arbeid kleiner, de marge blijft gelijk', () => {
        const standaard = kostprijs(slavink, G, B);
        const duur = kostprijs(slavink, G, B, regelsVan({ uurloon_cents: 3000 }).uurloonCents);
        expect(duur.arbeid_cents).toBeCloseTo(standaard.arbeid_cents * 2, 5);
        expect(duur.marge).toBe(standaard.marge);
        expect(rekenPlan([{ product_id: 'p1', stuks: 180 }], new Map([[slavink.id, slavink]]), G, B, 3000).arbeid_cents).toBe(3000);
    });

    it('de toets gebruikt de marge van de organisatie', () => {
        const k = kostprijs(slavink, G, B);
        const streng = toets(slavink, k, new Set(['g1']), new Set(['b1', 'b2']), regelsVan({ min_marge_pct: { basis: 65 } }));
        expect(streng.some((t) => !t.ok && t.melding.includes('minimaal 65%'))).toBe(true);
        expect(toets(slavink, k, new Set(['g1']), new Set(['b1', 'b2'])).every((t) => t.ok)).toBe(true);
    });
});

describe('pctNetOnder', () => {
    it('laat een cijfer achter de komma zien als afronden het tekort zou verbergen', () => {
        expect(pctNetOnder(0.499, 0.5)).toBe('49,9%');
        expect(pctNetOnder(0.4996, 0.5)).toBe('49,9%');
        expect(pctNetOnder(0.47, 0.5)).toBe('47%');
        expect(pctNetOnder(0.52, 0.5)).toBe('52%');
        expect(pctNetOnder(null, 0.5)).toBe('—');
    });

    it('de toets zegt niet meer "50% is te laag (minimaal 50%)"', () => {
        // kostprijs 56,6 ct; bij 49,9% marge hoort een prijs ex btw van 112,97 ct → € 1,2314 incl. 9%
        const p = { ...slavink, prijs_incl_cents: 123 };
        const k = kostprijs(p, G, B);
        expect(k.marge).toBeGreaterThan(0.495);
        expect(k.marge).toBeLessThan(0.5);
        const melding = toets(p, k, new Set(['g1']), new Set(['b1', 'b2'])).find((t) => !t.ok)?.melding ?? '';
        expect(melding).toContain('Marge 49,');
        expect(melding).not.toContain('Marge 50% is te laag');
    });
});

describe('kiloprijsLeverancier', () => {
    const sp = (over: Partial<LeverancierProduct>): LeverancierProduct => ({ price_cents: 1386, unit: 'kg', package_size: null, package_unit: 'g', total_base_quantity: null, base_unit: 'g', ...over });

    it('een prijs per kilo zonder verpakkingsinhoud is de kiloprijs', () => {
        expect(kiloprijsLeverancier(sp({}))).toBe(1386);
    });

    it('een pakprijs wordt gedeeld door de inhoud', () => {
        expect(kiloprijsLeverancier(sp({ price_cents: 3556, total_base_quantity: 1600 }))).toBe(2223);
        expect(kiloprijsLeverancier(sp({ price_cents: 1186, unit: 'stuk', total_base_quantity: null, package_size: 2, package_unit: 'kg', base_unit: null }))).toBe(593);
        expect(kiloprijsLeverancier(sp({ price_cents: '2500', total_base_quantity: '5000.000' }))).toBe(500);
    });

    it('geen kiloprijs bij stuks, liters, een lege prijs of een onbekende eenheid', () => {
        expect(kiloprijsLeverancier(sp({ unit: 'stuk', base_unit: null, package_unit: null }))).toBeNull();
        expect(kiloprijsLeverancier(sp({ total_base_quantity: 12, base_unit: 'stuk' }))).toBeNull();
        expect(kiloprijsLeverancier(sp({ total_base_quantity: 1000, base_unit: 'ml' }))).toBeNull();
        expect(kiloprijsLeverancier(sp({ price_cents: 0 }))).toBeNull();
        expect(kiloprijsLeverancier(sp({ price_cents: null }))).toBeNull();
        expect(kiloprijsLeverancier(sp({ unit: 'liter' }))).toBeNull();
    });

    it('komt overeen met de omrekening van de rest van de app (per 100 g)', () => {
        const rijen: LeverancierProduct[] = [
            sp({}), sp({ price_cents: 3556, total_base_quantity: 1600 }), sp({ price_cents: 799 }),
            sp({ price_cents: 1186, unit: 'stuk', package_size: 2, package_unit: 'kg', base_unit: null }),
        ];
        for (const r of rijen) {
            const kilo = kiloprijsLeverancier(r)!;
            const canon = supplierProductBaseCost({
                price_cents: Number(r.price_cents), unit: r.unit ?? '', package_size: r.package_size == null ? null : Number(r.package_size), package_unit: r.package_unit,
                total_base_quantity: r.total_base_quantity == null ? null : Number(r.total_base_quantity), base_unit: r.base_unit,
            });
            expect(canon?.base_unit).toBe('g');
            expect(Math.abs(kilo / 10 - canon!.base_cost_cents)).toBeLessThanOrEqual(0.5);
        }
    });
});

describe('prijsWijzigingen', () => {
    const kip: Grondstof = { id: 'g2', naam: 'Kipdij', leverancier: 'Kroon', prijs_per_kg_cents: 593, prijs_datum: null, notitie: null, actief: true, supplier_product_id: 77 };
    const gekoppeldGehakt: Grondstof = { ...gehakt, supplier_product_id: 12 };
    const kipKetjap: Product = { ...slavink, id: 'p2', naam: 'Kipdij ketjap', grondstof_id: 'g2', gram_rauw: 100, prijs_incl_cents: 175, bouwstenen: [{ bouwsteen_id: 'b2', aantal: 1 }] };
    const kipGestopt: Product = { ...kipKetjap, id: 'p3', naam: 'Kipdij oud', status: 'gestopt' };

    it('niets gekoppeld of dezelfde prijs: geen melding', () => {
        expect(prijsWijzigingen([gehakt, kip], new Map([[77, 593]]), [slavink, kipKetjap], B)).toEqual({ wijzigingen: [], onderMarge: [] });
        expect(prijsMeldingTekst({ wijzigingen: [], onderMarge: [] })).toBeNull();
    });

    it('een leveranciersproduct zonder kiloprijs telt niet als wijziging', () => {
        expect(prijsWijzigingen([kip], new Map([[77, null]]), [kipKetjap], B).wijzigingen).toEqual([]);
        expect(prijsWijzigingen([kip], new Map(), [kipKetjap], B).wijzigingen).toEqual([]);
    });

    it('telt de producten die met de nieuwe prijs onder de marge komen', () => {
        // kipdij ketjap: € 1,75 incl. = 160,55 ct ex. Bij € 5,93/kg kost hij 59,3 + 6 + 5 = 70,3 ct (marge 56%).
        // Bij € 7,60/kg: 76 + 6 + 5 = 87 ct → marge 45,8%, onder de 50%.
        const m = prijsWijzigingen([gekoppeldGehakt, kip], new Map([[77, 760], [12, 445]]), [slavink, kipKetjap, kipGestopt], B);
        expect(m.wijzigingen).toEqual([{ grondstof_id: 'g2', naam: 'Kipdij', oud_cents: 593, nieuw_cents: 760 }]);
        expect(m.onderMarge.map((p) => p.naam)).toEqual(['Kipdij ketjap']);
        expect(m.onderMarge[0].marge).toBeCloseTo(0.458, 2);
        expect(prijsMeldingTekst(m)).toEqual({
            titel: 'Prijs gewijzigd, 1 product onder de marge',
            tekst: 'Per kilo bij de leverancier: Kipdij € 5,93 → € 7,60. Onder de marge: Kipdij ketjap.',
        });
    });

    it('een kleine stijging of een daling laat de marge heel', () => {
        const m = prijsWijzigingen([kip], new Map([[77, 560]]), [kipKetjap], B);
        expect(m.wijzigingen).toHaveLength(1);
        expect(m.onderMarge).toEqual([]);
        expect(prijsMeldingTekst(m)).toEqual({
            titel: 'Prijs gewijzigd, 0 producten onder de marge',
            tekst: 'Per kilo bij de leverancier: Kipdij € 5,93 → € 5,60. Alle producten halen hun marge nog.',
        });
    });

    it('rekent met de marge van de organisatie', () => {
        const soepel = prijsWijzigingen([kip], new Map([[77, 760]]), [kipKetjap], B, regelsVan({ min_marge_pct: { basis: 40 } }));
        expect(soepel.onderMarge).toEqual([]);
    });

    it('houdt de melding kort bij veel wijzigingen', () => {
        const veel = Array.from({ length: 5 }, (_, n) => ({ grondstof_id: `g${n}`, naam: `Grondstof ${n + 1}`, oud_cents: 500, nieuw_cents: 600 }));
        const onder = Array.from({ length: 5 }, (_, n) => ({ product_id: `p${n}`, naam: `Product ${n + 1}`, marge: 0.4 }));
        const t = prijsMeldingTekst({ wijzigingen: veel, onderMarge: onder })!;
        expect(t.titel).toBe('Prijs gewijzigd, 5 producten onder de marge');
        expect(t.tekst).toBe('Per kilo bij de leverancier: Grondstof 1 € 5,00 → € 6,00, Grondstof 2 € 5,00 → € 6,00, Grondstof 3 € 5,00 → € 6,00 en nog 2. Onder de marge: Product 1, Product 2, Product 3 en nog 2.');
    });
});
