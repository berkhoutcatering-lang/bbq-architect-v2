import { describe, expect, it } from 'vitest';
import { prioTaken } from './vandaagBlokken';
import { bestellingTaken, dagenTot, seintjeVenster, TEKST_LETOP, type ZelfIngevoerdeRij } from './bestelling-taken';

const NU = new Date(2026, 11, 18, 9, 30); // 18 december, ochtend

function rij(p: Partial<ZelfIngevoerdeRij> & { klaar_op: string }): ZelfIngevoerdeRij {
    return {
        id: 6, nummer: 'HB-2026-0006', contact_naam: 'Nienke', bron: 'mail',
        wensen: { vegetarisch: 0, veganistisch: 0, glutenvrij: 0, allergenen: [], overig: ['geen olijven'] },
        winkel_order_regels: [
            { naam: 'Kerst-Box', aantal: 2, klaar_op: p.klaar_op },
            { naam: 'Kerstavonddiner', aantal: 2, klaar_op: p.klaar_op, prijs_volgt: true },
        ],
        ...p,
    };
}

describe('bestellingTaken', () => {
    it('een week van tevoren: met !, prijs volgt en de bron', () => {
        const [t] = bestellingTaken([rij({ klaar_op: '2026-12-23' })], NU);
        /* Een allergie of andere let-op blijft de hele week een eigen regel. */
        expect(t).toMatchObject({
            id: 'bestelling-6',
            urgentie: 'vandaag',
            titel: 'Over 5 dagen: Nienke — 2× Kerst-Box, 2× Kerstavonddiner',
            detail: '! geen olijven · prijs volgt (1) · Mail · HB-2026-0006',
            bron: 'winkel',
            onderwerp: 'bestelling:6',
        });
    });

    it('morgen is nu, over drie dagen is vandaag', () => {
        expect(bestellingTaken([rij({ klaar_op: '2026-12-19' })], NU)[0]!.urgentie).toBe('nu');
        expect(bestellingTaken([rij({ klaar_op: '2026-12-21' })], NU)[0]!.urgentie).toBe('vandaag');
        expect(bestellingTaken([rij({ klaar_op: '2026-12-19' })], NU)[0]!.titel).toMatch(/^Morgen:/);
    });

    it('verder dan een week, voorbij of van de website: geen taak', () => {
        expect(bestellingTaken([rij({ klaar_op: '2026-12-26' })], NU)).toEqual([]);
        expect(bestellingTaken([rij({ klaar_op: '2026-12-17' })], NU)).toEqual([]);
        const gewoon = [{ naam: 'Kerst-Box', aantal: 2, klaar_op: '2026-12-20' }];
        expect(bestellingTaken([rij({ klaar_op: '2026-12-20', bron: 'website', winkel_order_regels: gewoon })], NU)).toEqual([]);
        expect(bestellingTaken([rij({ klaar_op: '2026-12-20', bron: null, winkel_order_regels: gewoon })], NU)).toEqual([]);
    });

    it('de uitleg van de app zelf bij een websiteregel is geen allergie', () => {
        const regels = [{ naam: 'Cashewnoten', aantal: 1, klaar_op: '2026-12-23', prijs_volgt: true, toelichting: 'Besteld op de website als "cashewnoten"' }];
        expect(bestellingTaken([rij({ klaar_op: '2026-12-23', bron: 'website', wensen: null, winkel_order_regels: regels })], NU).map((t) => t.id)).toEqual(['bestellingen-zonder-prijs']);
    });

    it('van de website zonder prijs: wel op het lijstje, en morgen als eigen regel', () => {
        const wens = { wensen: null, bron: 'website' };
        expect(bestellingTaken([rij({ klaar_op: '2026-12-21', ...wens })], NU).map((t) => t.id)).toEqual(['bestellingen-zonder-prijs']);
        const morgen = bestellingTaken([rij({ klaar_op: '2026-12-19', ...wens })], NU);
        expect(morgen.map((t) => t.id)).toEqual(['bestelling-6', 'bestellingen-zonder-prijs']);
        expect(morgen[0]!.detail).toBe('prijs volgt (1) · Website · HB-2026-0006');
    });

    it('zonder let-op: alleen vandaag en morgen een eigen regel, de rest staat in de planning', () => {
        const zonder = (id: number, klaar_op: string, prijs_volgt = false) => rij({ id, klaar_op, wensen: null, winkel_order_regels: [{ naam: 'Schaal', aantal: 1, klaar_op, prijs_volgt }] });
        const t = bestellingTaken([zonder(1, '2026-12-19'), zonder(2, '2026-12-20'), zonder(3, '2026-12-18')], NU);
        expect(t.map((x) => x.id)).toEqual(['bestelling-3', 'bestelling-1']);
        expect(t[0]!.href).toBe('/verkoop/webshop#order=HB-2026-0006');
    });

    it('zonder prijs: samen één regel, ook die van morgen telt mee', () => {
        const zonder = (id: number, klaar_op: string) => rij({ id, klaar_op, wensen: null, winkel_order_regels: [{ naam: 'Schaal', aantal: 1, klaar_op, prijs_volgt: true }] });
        const t = bestellingTaken([zonder(1, '2026-12-19'), zonder(2, '2026-12-20'), zonder(3, '2026-12-24')], NU);
        expect(t.map((x) => x.titel)).toEqual(['Morgen: Nienke — 1× Schaal', '3 bestellingen hebben nog geen prijs']);
        expect(t[1]).toMatchObject({ urgentie: 'vandaag', actie: 'Prijzen invullen', href: '/verkoop/webshop#prijs', detail: 'Ophalen tot en met donderdag 24 december' });
        expect(bestellingTaken([zonder(3, '2026-12-24')], NU)).toMatchObject([{ urgentie: 'vandaag', titel: '1 bestelling heeft nog geen prijs' }]);
    });

    it('een let-op over zes dagen komt ook echt door het filter van Mijn lijstje', () => {
        const { taken } = prioTaken({ winkel: bestellingTaken([rij({ klaar_op: '2026-12-24' })], NU), notitie: [], overig: [] }, 50);
        expect(taken.map((t) => t.id)).toEqual(['bestelling-6', 'bestellingen-zonder-prijs']);
    });

    it.each([
        'kan niet tegen ei', 'kan niet tegen ei en schaaldieren', 'geen eieren graag', 'ei-vrij', 'eivrij', 'geen vis, anafylaxie', 'anafylactische shock', 'sesam mag niet', 'schaaldieren', 'garnalen, dus schaaldier',
        'zonder melk aub', 'zonder koemelk', 'melkvrij', 'liever geen vis', 'visvrij', 'zonder mosterd', 'mosterd-vrij', 'soja', 'geen sojasaus', 'selderij', 'knolselderij', 'lupine', 'lupinemeel', 'sulfiet', 'sulfieten',
    ])('let op: %s', (t) => expect(TEKST_LETOP.test(t)).toBe(true));
    it.each(['1× Eiersalade: prijs volgt', 'mosterdsoep', 'mosterd-dille', 'Kabeljauw met mosterd-dille', 'vissoep', 'karnemelk erbij', 'gerookte vis', 'zonder eiersalade', 'bij de vis vrijdag ophalen', 'Zalm van de visboer', 'meisje van de bakkerij', 'geen eigen schaal'])(
        'geen let-op: %s', (t) => expect(TEKST_LETOP.test(t)).toBe(false));

    it('een allergie die alleen in de tekst staat telt ook als let-op', () => {
        const regel = (toelichting: string | null) => [{ naam: 'Schaal', aantal: 1, klaar_op: '2026-12-23', toelichting }];
        const [a] = bestellingTaken([rij({ klaar_op: '2026-12-23', wensen: null, winkel_order_regels: regel('1 persoon notenallergie') })], NU);
        expect(a!.detail).toMatch(/^! lees de opmerking/);
        expect(bestellingTaken([rij({ klaar_op: '2026-12-23', wensen: null, opmerking: 'Graag glutenvrij', winkel_order_regels: regel(null) })], NU)).toHaveLength(1);
        expect(bestellingTaken([rij({ klaar_op: '2026-12-23', wensen: null, opmerking: 'Belt nog even', winkel_order_regels: regel(null) })], NU)).toEqual([]);
    });

    it('ook met trema, en naast een ander let-op-punt', () => {
        const met = (opmerking: string, overig: string[]) => bestellingTaken([rij({ klaar_op: '2026-12-23', opmerking, wensen: { vegetarisch: 0, veganistisch: 0, glutenvrij: 0, allergenen: [], overig } })], NU)[0]?.detail ?? '';
        expect(met('1x coëliakie', [])).toContain('! lees de opmerking');
        expect(met('geen walnoot', [])).toContain('! lees de opmerking');
        expect(met('notenallergie', ['geen olijven'])).toMatch(/^! geen olijven · ! lees de opmerking/);
    });

    it('al afgerekend: de prijs kan niet meer, dus die vraag staat er niet', () => {
        const r = rij({ klaar_op: '2026-12-21', wensen: null, rest_betaald_at: '2026-12-18T08:00:00Z' });
        expect(bestellingTaken([r], NU)).toEqual([]);
    });

    it('al opgehaald: van de lijst, maar een open prijs telt nog mee', () => {
        const weg = (prijs_volgt: boolean) => rij({ klaar_op: '2026-12-18', winkel_order_regels: [{ naam: 'Schaal', aantal: 1, klaar_op: '2026-12-18', prijs_volgt, opgehaald_at: '2026-12-18T08:00:00Z' }] });
        expect(bestellingTaken([weg(false)], NU)).toEqual([]);
        expect(bestellingTaken([weg(true)], NU).map((x) => x.id)).toEqual(['bestellingen-zonder-prijs']);
    });

    it('de vroegste eerst', () => {
        const t = bestellingTaken([rij({ id: 1, klaar_op: '2026-12-24' }), rij({ id: 2, klaar_op: '2026-12-20' })], NU);
        expect(t.map((x) => x.id)).toEqual(['bestelling-2', 'bestelling-1', 'bestellingen-zonder-prijs']);
    });
});

describe('kalender', () => {
    it('telt hele dagen, ook over de jaargrens', () => {
        expect(dagenTot('2026-12-18', NU)).toBe(0);
        expect(dagenTot('2027-01-01', NU)).toBe(14);
        expect(seintjeVenster(NU)).toEqual({ van: '2026-12-18', tot: '2026-12-25' });
    });
});
