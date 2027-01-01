/**
 * Voorraad aan, V2 en V3: de afhaaltas van de site als order die reserveert,
 * en de weigering van wat op is (zonder aantal).
 * Opdracht: docs/OPDRACHT-BBQ-ARCHITECT-VOORRAAD-AAN.md §3.
 */
import { describe, expect, it } from 'vitest';
import { afhaaltasOpmerking, afhaaltasTekort, leesAfhaaltas, planAfhaaltas, type Afhaaltas } from './afhaaltas';
import type { HandmatigeBronnen } from './handmatig';
import type { Artikel, Product, Slot } from './rekenen';
import type { VrijProduct } from './vrij';

function artikel(p: Partial<Artikel> & Pick<Artikel, 'id' | 'slug' | 'naam'>): Artikel {
    return {
        eenheid: 'per stuk', telt: 'stuks', prijs_cents: null, btw_pct: 9, minimum: 1, maximum: null,
        verzendbaar: false, gekoeld: false, moment_soort: 'geen', moment_groep: null, afhaalmoment_tekst: null,
        capaciteit_soort: 'aantal', doos_klein_max: null, doos_groot: null, voorraad: null, actief: true, publiek: true,
        ...p,
    };
}
const product = (id: string, naam: string, eenheid: 'stuk' | 'gram' = 'stuk'): Product =>
    ({ id, naam, type: 'overig', eenheid, prijs_per: 1, winkelprijs_incl_cents: null, inkoop_excl_cents: null, btw_pct: 9, alcohol: false, voorraad: null, actief: true });
const slot = (id: string, artikel_id: string, product: string, hoeveelheid: number, eenheid: 'stuk' | 'gram' = 'stuk'): Slot =>
    ({ id, artikel_id, volgorde: 0, slot_type: 'overig', naam: 'x', hoeveelheid, eenheid, per: 'stuk', standaard_product_id: product, wisselbaar: false, alternatieven: [] });

const MRHOP = artikel({ id: 'a-mrhop', slug: 'mr-hop', naam: 'Mr. Hop', prijs_cents: 350, btw_pct: 21 });
const WORST4 = artikel({ id: 'a-worst4', slug: 'droge-worst-4', naam: 'Droge worst, 4 voor € 11', prijs_cents: 1100 });
const HAAS = artikel({ id: 'a-haas', slug: 'haasbiefstuk', naam: 'Haasbiefstuk', prijs_cents: 899, moment_soort: 'dag', moment_groep: 'vlees' });
const BOX = artikel({ id: 'a-box', slug: 'kerst-box', naam: 'Kerst-Box', prijs_cents: 2350, moment_soort: 'dag', moment_groep: 'kerst-box' });
const PAKKET = artikel({ id: 'a-pak', slug: 'bierpakket-35', naam: 'Bierpakket € 35', prijs_cents: 3500, moment_groep: 'geschenkpakket' });
const INTERN = artikel({ id: 'a-int', slug: 'alleen-toonbank', naam: 'Alleen aan de toonbank', prijs_cents: 100, publiek: false });

const BRON: HandmatigeBronnen = {
    artikelen: [MRHOP, WORST4, HAAS, BOX, PAKKET, INTERN],
    producten: [product('p-mrhop', 'Mr. Hop'), product('p-worst', 'Droge worst'), product('p-haas', 'Haasbiefstuk', 'gram')],
    slots: [slot('s1', 'a-mrhop', 'p-mrhop', 1), slot('s2', 'a-worst4', 'p-worst', 4), slot('s3', 'a-haas', 'p-haas', 100, 'gram')],
};

const tas = (over: Partial<Afhaaltas> = {}): Afhaaltas => ({
    regels: [{ slug: 'mr-hop', aantal: 2, datum: '2026-12-09' }],
    ophaler: '', opmerking: '', totaalCenten: null,
    ...over,
});

const vrij = (product_id: string, n: number | null): VrijProduct =>
    ({ product_id, naam: product_id, eenheid: 'stuk', ligt_er: n, gereserveerd: 0, vrij: n, bijgehouden: n != null });

describe('leesAfhaaltas', () => {
    it('alleen bij een afhaaltas-lead met een geldig veld', () => {
        const veld = { regels: [{ slug: 'mr-hop', aantal: 1, datum: '2026-12-09' }] };
        expect(leesAfhaaltas({ event_type: 'Afhaaltas · betalen bij afhalen', afhaaltas: veld })).toMatchObject({ regels: [{ slug: 'mr-hop', aantal: 1 }], ophaler: '' });
        expect(leesAfhaaltas({ event_type: 'Bruiloft', afhaaltas: veld })).toBeNull();
        expect(leesAfhaaltas({ event_type: 'Afhaaltas · betalen bij afhalen' })).toBeNull();
        expect(leesAfhaaltas({ event_type: 'Afhaaltas', afhaaltas: { regels: [{ slug: 'mr-hop', aantal: 0 }] } })).toBeNull();
    });
});

describe('planAfhaaltas', () => {
    it('rekent met de prijzen van BBQ Architect, ook als de site iets anders stuurt', () => {
        const uit = planAfhaaltas(tas({ totaalCenten: 1 }), BRON);
        expect(uit.ok).toBe(true);
        if (uit.ok === false) return;
        expect(uit.plan.subtotaalCenten).toBe(700);
        expect(uit.plan.regels[0]).toMatchObject({ artikel_id: 'a-mrhop', stukCenten: 350, datum: '2026-12-09' });
    });

    it('een combideal boekt de losse producten: 4 voor € 11 = 4 worsten per stuk', () => {
        const uit = planAfhaaltas(tas({ regels: [{ slug: 'droge-worst-4', aantal: 2, datum: '2026-12-09' }] }), BRON);
        expect(uit.ok && uit.plan.regels[0]!.componenten).toEqual([expect.objectContaining({ product_id: 'p-worst', hoeveelheid: 8 })]);
    });

    it('per regel een eigen afhaaldag; zonder dag de eerste dag van de aanvraag', () => {
        const uit = planAfhaaltas(tas({ regels: [
            { slug: 'haasbiefstuk', aantal: 3, datum: '2026-12-11' },
            { slug: 'mr-hop', aantal: 1, datum: null },
            { slug: 'droge-worst-4', aantal: 1, datum: '2026-12-09' },
        ] }), BRON);
        expect(uit.ok).toBe(true);
        if (uit.ok === false) return;
        expect(uit.plan.eersteDag).toBe('2026-12-09');
        expect(uit.plan.regels.map((r) => r.datum)).toEqual(['2026-12-11', '2026-12-09', '2026-12-09']);
        expect(uit.plan.regels[0]).toMatchObject({ groep: 'vlees', vasteDag: true });
    });

    it('de Kerst-Box en de geschenkpakketten doen niet mee', () => {
        const uit = planAfhaaltas(tas({ regels: [{ slug: 'kerst-box', aantal: 4, datum: '2026-12-24' }, { slug: 'bierpakket-35', aantal: 1, datum: '2026-12-09' }] }), BRON);
        expect(uit.ok).toBe(false);
        expect(uit.ok === false && uit.reden).toContain('Kerst-Box gaat niet via de afhaaltas');
        expect(uit.ok === false && uit.reden).toContain('Bierpakket € 35');
    });

    const OPMAAT = artikel({ id: 'a-opmaat', slug: 'op-maat', naam: 'Op maat', publiek: false });
    const metOpMaat = (...extra: Artikel[]): HandmatigeBronnen => ({ ...BRON, artikelen: [...BRON.artikelen, OPMAAT, ...extra] });

    it('een onbekend artikel houdt de tas niet tegen: het wordt een regel zonder prijs, de rest blijft gewoon staan', () => {
        const uit = planAfhaaltas(tas({ regels: [
            { slug: 'marmelade-abrikoos', aantal: 2, datum: '2026-12-11' },
            { slug: 'mr-hop', aantal: 2, datum: '2026-12-09' },
        ] }), metOpMaat());
        expect(uit.ok).toBe(true);
        if (uit.ok === false) return;
        expect(uit.plan.regels[0]).toMatchObject({ artikel_id: 'a-opmaat', naam: 'Marmelade abrikoos (prijs volgt)', aantal: 2, bedragCenten: 0, prijs_volgt: true, datum: '2026-12-11' });
        expect(uit.plan.regels[0]!.toelichting).toContain('marmelade-abrikoos');
        expect(uit.plan.regels[1]).toMatchObject({ artikel_id: 'a-mrhop', bedragCenten: 700, prijs_volgt: false, datum: '2026-12-09' });
        expect(uit.plan.subtotaalCenten).toBe(700);
        expect(uit.plan.nakijken).toEqual([expect.stringContaining('Marmelade abrikoos')]);
    });

    it('een artikel dat uit staat of geen prijs heeft: ook een regel zonder prijs, met zijn eigen naam, btw en 18+', () => {
        const UIT = artikel({ id: 'a-uit', slug: 'quad', naam: 'Quadruppeltje', prijs_cents: 400, btw_pct: 21, alcohol: true, actief: false });
        const LEEG = artikel({ id: 'a-leeg', slug: 'nieuw', naam: 'Nieuw bier', btw_pct: 21 });
        const uit = planAfhaaltas(tas({ regels: [{ slug: 'quad', aantal: 1, datum: '2026-12-09' }, { slug: 'nieuw', aantal: 1, datum: null }] }), metOpMaat(UIT, LEEG));
        expect(uit.ok && uit.plan.regels[0]).toMatchObject({ artikel_id: 'a-opmaat', naam: 'Quadruppeltje (prijs volgt)', btw_pct: 21, alcohol: true, prijs_volgt: true });
        expect(uit.ok && uit.plan.regels[1]).toMatchObject({ naam: 'Nieuw bier (prijs volgt)', prijs_volgt: true });
    });

    it('een artikel dat niet open staat voor de website reserveert niets en zegt de klant niets; de kassaprijs staat erbij voor Mathijs', () => {
        const bron = metOpMaat();
        const uit = planAfhaaltas(tas({ regels: [{ slug: 'alleen-toonbank', aantal: 1, datum: '2026-12-09' }] }), { ...bron, slots: [...bron.slots, slot('s-int', 'a-int', 'p-mrhop', 1)] });
        if (uit.ok === false) throw new Error(uit.reden);
        expect(uit.plan.regels[0]).toMatchObject({ artikel_id: 'a-opmaat', naam: 'Alleen aan de toonbank (prijs volgt)', bedragCenten: 0, prijs_volgt: true, componenten: [] });
        expect(uit.plan.regels[0]!.toelichting).toMatch(/Aan de kassa: €\s?1,00 per stuk/);
        expect(afhaaltasTekort(uit.plan.regels, [vrij('p-mrhop', 0)])).toEqual([]);
    });

    it('uitgezet maar gekoppeld met een factor: de genoemde kassaprijs hoort bij de eenheid van de site', () => {
        const KAAS = artikel({ id: 'a-kaas', slug: 'oude-kaas', naam: 'Oude kaas', eenheid: 'per kg', verkoop_per: 'kg', prijs_cents: 1868, website_slug: 'boerenkaas', website_factor: 0.1, actief: false });
        const VLEES = artikel({ id: 'a-vlees', slug: 'cowboy', naam: 'Cowboyvlees', eenheid: 'per 100 gram', prijs_cents: 250, website_slug: 'cowboyvlees', website_factor: 5, actief: false });
        const uit = planAfhaaltas(tas({ regels: [{ slug: 'boerenkaas', aantal: 1, datum: '2026-12-09' }, { slug: 'cowboyvlees', aantal: 1, datum: '2026-12-09' }] }), metOpMaat(KAAS, VLEES));
        if (uit.ok === false) throw new Error(uit.reden);
        expect(uit.plan.regels.map((r) => r.naam)).toEqual(['Oude kaas (per 100 gram) (prijs volgt)', 'Cowboyvlees (per 5 × 100 gram) (prijs volgt)']);
        expect(uit.plan.regels[0]!.toelichting).toMatch(/Aan de kassa: €\s?1,87 per 100 gram/);
        expect(uit.plan.regels[1]!.toelichting).toMatch(/Aan de kassa: €\s?12,50 per 5 × 100 gram/);
    });

    it('een onbekend artikel vraagt om 18+ tot het is nagekeken', () => {
        const uit = planAfhaaltas(tas({ regels: [{ slug: 'onbekende-wijn', aantal: 1, datum: '2026-12-09' }] }), metOpMaat());
        expect(uit.ok && uit.plan.regels[0]!.alcohol).toBe(true);
    });

    it('het op-maat-artikel staat uit: geen order (de database zou hem weigeren)', () => {
        const uit = planAfhaaltas(tas({ regels: [{ slug: 'onbekend', aantal: 1, datum: '2026-12-09' }] }), { ...BRON, artikelen: [...BRON.artikelen, { ...OPMAAT, actief: false }] });
        expect(uit.ok).toBe(false);
    });

    it('zonder nakijkpunten is de lijst leeg; het verborgen artikel zelf is niet te bestellen; een vreemde slug geeft geen order', () => {
        const goed = planAfhaaltas(tas(), metOpMaat());
        expect(goed.ok && goed.plan.nakijken).toEqual([]);
        const opMaat = planAfhaaltas(tas({ regels: [{ slug: 'op-maat', aantal: 1, datum: '2026-12-09' }] }), metOpMaat());
        expect(opMaat.ok).toBe(false);
        expect(planAfhaaltas(tas({ regels: [{ slug: 'Bel <b>dit</b> nummer', aantal: 1, datum: '2026-12-09' }] }), metOpMaat()).ok).toBe(false);
    });

    it('zonder enige afhaaldag geen order: niets raden', () => {
        expect(planAfhaaltas(tas({ regels: [{ slug: 'mr-hop', aantal: 1, datum: null }] }), BRON)).toEqual({ ok: false, reden: 'De aanvraag heeft geen afhaaldag.' });
    });
});

describe('afhaaltasTekort (V3: de order weigert wat op is)', () => {
    const plan = (a: Afhaaltas) => { const u = planAfhaaltas(a, BRON); if (u.ok === false) throw new Error(u.reden); return u.plan.regels; };

    it('op: de naam, zonder aantal', () => {
        const m = afhaaltasTekort(plan(tas()), [vrij('p-mrhop', 0)]);
        expect(m).toEqual(['Mr. Hop is even op. Haal het uit je afhaaltas.']);
        expect(m.join(' ')).not.toMatch(/\d/);
    });

    it('minder vrij dan gevraagd: geen aantal, wel de naam', () => {
        expect(afhaaltasTekort(plan(tas({ regels: [{ slug: 'mr-hop', aantal: 5, datum: '2026-12-09' }] })), [vrij('p-mrhop', 3)]))
            .toEqual(['Zoveel Mr. Hop hebben we nu niet. Neem er minder, of bel ons.']);
    });

    it('wat er wel is, en wat niet bijgehouden wordt: geen weigering', () => {
        expect(afhaaltasTekort(plan(tas()), [vrij('p-mrhop', 2)])).toEqual([]);
        expect(afhaaltasTekort(plan(tas()), [vrij('p-mrhop', null)])).toEqual([]);
        expect(afhaaltasTekort(plan(tas()), [])).toEqual([]);
    });

    it('per pakje (Veerbeek): geen pakje meer = op; nog een pakje = mag (een pakje heeft geen gram)', () => {
        const r = plan(tas({ regels: [{ slug: 'haasbiefstuk', aantal: 3, datum: '2026-12-11' }] }));
        expect(afhaaltasTekort(r, [vrij('p-haas', null)], [{ product_id: 'p-haas', op_voorraad: 0 }])).toEqual(['Haasbiefstuk is even op. Haal het uit je afhaaltas.']);
        expect(afhaaltasTekort(r, [vrij('p-haas', null)], [{ product_id: 'p-haas', op_voorraad: 1 }])).toEqual([]);
    });

    it('telt de hele tas per product: twee regels die samen te veel vragen', () => {
        const r = plan(tas({ regels: [{ slug: 'droge-worst-4', aantal: 1, datum: '2026-12-09' }, { slug: 'droge-worst-4', aantal: 1, datum: '2026-12-11' }] }));
        expect(afhaaltasTekort(r, [vrij('p-worst', 6)])).toEqual(['Zoveel Droge worst, 4 voor € 11 hebben we nu niet. Neem er minder, of bel ons.']);
    });
});

describe('afhaaltasOpmerking', () => {
    it('herkomst, ophaler, opmerking en een prijsverschil', () => {
        const a = tas({ ophaler: 'Jan', opmerking: 'graag in een doos', totaalCenten: 650 });
        const u = planAfhaaltas(a, BRON);
        if (u.ok === false) throw new Error(u.reden);
        const t = afhaaltasOpmerking(a, u.plan);
        expect(t).toContain('Afhaaltas via de website, betalen bij afhalen.');
        expect(t).toContain('Haalt op: Jan.');
        expect(t).toContain('Opmerking van de klant: graag in een doos');
        expect(t).toMatch(/de site rekende €\s?6,50, BBQ Architect €\s?7,00/);
    });
    it('nog een prijs in te vullen: dat staat er, met het bedrag van de site', () => {
        const a = tas({ regels: [{ slug: 'mr-hop', aantal: 2, datum: '2026-12-09' }, { slug: 'pretzelmix', aantal: 1, datum: '2026-12-09' }], totaalCenten: 920 });
        const u = planAfhaaltas(a, { ...BRON, artikelen: [...BRON.artikelen, artikel({ id: 'a-opmaat', slug: 'op-maat', naam: 'Op maat', publiek: false })] });
        if (u.ok === false) throw new Error(u.reden);
        const t = afhaaltasOpmerking(a, u.plan);
        /* Alleen wat ook na het invullen nog waar is: geen bedrag dat de kassa vraagt. */
        expect(t).toMatch(/Bij het bestellen was niet elke prijs bekend. De site rekende voor alles samen €\s?9,20/);
        expect(t).not.toContain('De kassa vraagt');
        expect(t).not.toContain('kijk de prijs na');
    });
    it('geen verschil: geen let-op', () => {
        const a = tas({ totaalCenten: 700 });
        const u = planAfhaaltas(a, BRON);
        if (u.ok === false) throw new Error(u.reden);
        expect(afhaaltasOpmerking(a, u.plan)).not.toContain('Let op');
    });
});

describe('slug van de website (website_slug, §6.5)', () => {
    const ROOM = artikel({ id: 'a-room', slug: 'roomschijf-7795', naam: 'Roomschijf', prijs_cents: 175, publiek: false, website_slug: 'roomschijf', website_factor: 4 });
    const bron: HandmatigeBronnen = { ...BRON, artikelen: [...BRON.artikelen, ROOM], slots: [...BRON.slots, slot('s9', 'a-room', 'p-room', 1)] };

    it('de site stuurt haar eigen slug en eenheid: 2 × per 4 = 8 roomschijven aan de kassaprijs', () => {
        const uit = planAfhaaltas(tas({ regels: [{ slug: 'roomschijf', aantal: 2, datum: '2026-12-09' }] }), bron);
        expect(uit.ok && uit.plan.regels[0]).toMatchObject({ artikel_id: 'a-room', slug: 'roomschijf-7795', aantal: 2, stukCenten: 700, bedragCenten: 1400, eenheid: 'per 4 × stuk' });
        expect(uit.ok && uit.plan.regels[0]!.componenten).toEqual([expect.objectContaining({ product_id: 'p-room', hoeveelheid: 8 })]);
    });

    it('een bakje van ± 250 gram bij een kassa-artikel per 100 gram: factor 2,5, ook in de voorraad', () => {
        const ENTRE = artikel({ id: 'a-entre', slug: 'entrecote', naam: 'Entrecote', eenheid: 'per 100 gram', prijs_cents: 575, website_factor: 2.5 });
        const b2: HandmatigeBronnen = { ...BRON, artikelen: [...BRON.artikelen, ENTRE], slots: [...BRON.slots, slot('s10', 'a-entre', 'p-entre', 100, 'gram')] };
        const uit = planAfhaaltas(tas({ regels: [{ slug: 'entrecote', aantal: 2, datum: '2026-12-09' }] }), b2);
        expect(uit.ok && uit.plan.regels[0]).toMatchObject({ stukCenten: 1438, bedragCenten: 2876, eenheid: 'per 2,5 × 100 gram' });
        expect(uit.ok && uit.plan.regels[0]!.componenten[0]!.hoeveelheid).toBe(500);
        expect(afhaaltasTekort(uit.ok ? uit.plan.regels : [], [{ product_id: 'p-entre', naam: 'Entrecote', eenheid: 'gram', ligt_er: 400, gereserveerd: 0, vrij: 400, bijgehouden: true }]))
            .toEqual(['Zoveel Entrecote hebben we nu niet. Neem er minder, of bel ons.']);
    });

    it('gekoppeld telt als open voor de website, ook zonder vinkje publiek', () => {
        expect(planAfhaaltas(tas({ regels: [{ slug: 'roomschijf', aantal: 1, datum: '2026-12-09' }] }), bron).ok).toBe(true);
    });

    it('een slug die een ander artikel als website_slug heeft, wijst naar dat andere artikel', () => {
        const OUD = artikel({ id: 'a-oud', slug: 'roomschijf', naam: 'Oude roomschijf', prijs_cents: 999 });
        const uit = planAfhaaltas(tas({ regels: [{ slug: 'roomschijf', aantal: 1, datum: '2026-12-09' }] }), { ...bron, artikelen: [OUD, ...bron.artikelen] });
        expect(uit.ok && uit.plan.regels[0]!.artikel_id).toBe('a-room');
    });

    it('per kilo aan de kassa, per 100 gram op de site: een tiende van de kiloprijs en 100 gram uit de voorraad', () => {
        const KAAS = artikel({ id: 'a-kaas', slug: 'oude-kaas-mh4m', naam: 'Oude kaas', eenheid: 'per kg', verkoop_per: 'kg', prijs_cents: 1868, publiek: false, website_slug: 'boerenkaas-oud', website_factor: 0.1 });
        const b2: HandmatigeBronnen = { ...BRON, artikelen: [...BRON.artikelen, KAAS], slots: [...BRON.slots, slot('s11', 'a-kaas', 'p-kaas', 1, 'gram')] };
        const uit = planAfhaaltas(tas({ regels: [{ slug: 'boerenkaas-oud', aantal: 3, datum: '2026-12-09' }] }), b2);
        expect(uit.ok && uit.plan.regels[0]).toMatchObject({ naam: 'Oude kaas (per 100 gram)', stukCenten: 187, bedragCenten: 561, eenheid: 'per 100 gram' });
        expect(uit.ok && uit.plan.regels[0]!.componenten[0]!.hoeveelheid).toBe(300);
    });

    it('per kilo zonder omrekening: een hele kilo is 1000 gram uit de voorraad', () => {
        const KAAS = artikel({ id: 'a-kaas', slug: 'kaas-kilo', naam: 'Kaas', eenheid: 'per kg', verkoop_per: 'kg', prijs_cents: 1500 });
        const b2: HandmatigeBronnen = { ...BRON, artikelen: [...BRON.artikelen, KAAS], slots: [...BRON.slots, slot('s12', 'a-kaas', 'p-kaas', 1, 'gram')] };
        const uit = planAfhaaltas(tas({ regels: [{ slug: 'kaas-kilo', aantal: 2, datum: '2026-12-09' }] }), b2);
        expect(uit.ok && uit.plan.regels[0]).toMatchObject({ bedragCenten: 3000, eenheid: 'per kg' });
        expect(uit.ok && uit.plan.regels[0]!.componenten[0]!.hoeveelheid).toBe(2000);
    });
});

it('bewaart de voorraad per website-eenheid en weigert ook een klein tekort', () => {
    const kaas = artikel({ id: 'a-kaas', slug: 'kaas', naam: 'Kaas', prijs_cents: 500, website_factor: 2 });
    const bron: HandmatigeBronnen = {
        artikelen: [kaas],
        producten: [product('p-kaas', 'Kaas', 'gram')],
        slots: [slot('s1', 'a-kaas', 'p-kaas', 100.0002, 'gram')],
    };
    const uit = planAfhaaltas(tas({ regels: [{ slug: 'kaas', aantal: 1, datum: '2026-12-09' }] }), bron);
    expect(uit.ok).toBe(true);
    if (uit.ok === false) return;
    expect(uit.plan.regels[0]!.componenten[0]!.hoeveelheid).toBe(200.0004);
    expect(afhaaltasTekort(uit.plan.regels, [vrij('p-kaas', 200)])).toHaveLength(1);
    expect(afhaaltasTekort(uit.plan.regels, [vrij('p-kaas', 200.0004)])).toEqual([]);
});
