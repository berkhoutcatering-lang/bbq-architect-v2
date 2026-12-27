/**
 * Voorraad aan, V4: de bestellijst telt de kassa (V1) en de afhaaltas (V2) mee.
 *   beschikbaar = voorraad (de Toonbank heeft al afgeboekt) − gereserveerd
 *                 (betaalde orders, ook de afhaaltas, nog niet klaargezet)
 *   op de lijst als beschikbaar + onderweg ≤ minimum, aanvullen tot, in hele besteleenheden.
 */
import { describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { laadWinkelBestelling, laadWinkelBestelRegels } from './winkelBestelling';

type Rij = Record<string, unknown>;

function nep(t: { producten: Rij[]; slots?: Rij[]; artikelen?: Rij[]; lijnen?: Rij[]; vrij?: Rij[] | null; logboek?: Rij[]; kapot?: string; code?: string }) {
    const rpcs: string[] = [];
    const tabellen: Record<string, Rij[]> = {
        winkel_producten: t.producten,
        winkel_artikel_slots: t.slots ?? [],
        winkel_artikelen: t.artikelen ?? [],
        inkoop_order_lines: t.lijnen ?? [],
        winkel_voorraad_mutaties: t.logboek ?? [],
    };
    const client = {
        from(tabel: string) {
            const keten: Record<string, unknown> = {};
            const antwoord = () => (tabel === t.kapot ? { data: null, error: { message: 'kapot', code: t.code } } : { data: tabellen[tabel] ?? [], error: null });
            for (const m of ['select', 'eq', 'or', 'in', 'not', 'gte', 'order', 'limit']) keten[m] = () => keten;
            keten.range = (van: number, tot: number) => { const a = antwoord(); return Promise.resolve({ ...a, data: a.data?.slice(van, tot + 1) ?? null }); };
            keten.maybeSingle = () => { const a = antwoord(); return Promise.resolve({ ...a, data: a.data?.[0] ?? null }); };
            keten.then = (ok: (v: unknown) => unknown) => Promise.resolve(antwoord()).then(ok);
            return keten;
        },
        async rpc(naam: string) {
            rpcs.push(naam);
            if (naam === 'winkel_vrij_producten') return t.vrij === null ? { data: null, error: { message: 'kapot' } } : { data: t.vrij ?? [], error: null };
            return { data: 0, error: null };
        },
    };
    return { client: client as unknown as SupabaseClient, rpcs };
}

const mrHop = (over: Rij = {}): Rij => ({
    id: 'p-mrhop', naam: 'Mr. Hop', type: 'bier', eenheid: 'stuk', voorraad: 9, drempel: 10, par_niveau: 30,
    bestel_hoeveelheid: 24, bestel_eenheid_naam: 'krat', bestel_prijs_cents: 2160, bestel_handmatig: null, leverancier_id: 4, btw_pct: 21,
    ...over,
});

describe('bestellijst winkel (V4)', () => {
    it('na de kassa (voorraad 9) en een afhaaltas die er 2 reserveert: 7 vrij → 1 krat (24), met de regel waarom', async () => {
        const { client, rpcs } = nep({ producten: [mrHop()], vrij: [{ product_id: 'p-mrhop', gereserveerd: 2 }] });
        const [r] = await laadWinkelBestelRegels(client, 'org-1');
        expect(r).toMatchObject({ winkel_product_id: 'p-mrhop', beschikbaar: 7, nodig: 23, besteld: 24, eenheid_label: '1 krat (24)', leverancier_id: 4 });
        expect(r!.uitleg).toBe('7 st. vrij · minimum 10 st. · aanvullen tot 30 st. → 23 st. nodig → 1 krat (24)');
        /* Eén aanroep voor alle producten, niet één per product. */
        expect(rpcs).toEqual(['winkel_vrij_producten']);
    });

    it('wat al onderweg is telt mee: dan niet nog eens op de lijst', async () => {
        const { client } = nep({
            producten: [mrHop()],
            vrij: [{ product_id: 'p-mrhop', gereserveerd: 2 }],
            lijnen: [{ winkel_product_id: 'p-mrhop', qty_ordered: 24, qty_received: 0 }],
        });
        expect(await laadWinkelBestelRegels(client, 'org-1')).toEqual([]);
    });

    it('boven het minimum: niets', async () => {
        const { client } = nep({ producten: [mrHop({ voorraad: 20 })], vrij: [{ product_id: 'p-mrhop', gereserveerd: 2 }] });
        expect(await laadWinkelBestelRegels(client, 'org-1')).toEqual([]);
    });

    it('geen minimum en in geen enkel artikel: nooit op de lijst (niets verzonnen)', async () => {
        const { client } = nep({ producten: [mrHop({ drempel: null, par_niveau: null, voorraad: 0 })], vrij: [] });
        expect(await laadWinkelBestelRegels(client, 'org-1')).toEqual([]);
    });

    it('lukt de ene aanroep niet, dan per product (zoals vroeger)', async () => {
        const { client, rpcs } = nep({ producten: [mrHop()], vrij: null });
        const [r] = await laadWinkelBestelRegels(client, 'org-1');
        expect(r).toMatchObject({ beschikbaar: 9 });
        expect(rpcs).toEqual(['winkel_vrij_producten', 'winkel_bezetting_product']);
    });
});

describe('geen aantal gokken', () => {
    const NU = new Date('2027-02-15T10:00:00Z');
    /* Vier weken logboek: elke week 7 verkocht. Het logboek zelf begon ruim daarvoor. */
    const weken = (id = 'p-mrhop'): Rij[] => [
        { winkel_product_id: 'p-ander', type: 'telling', hoeveelheid: 5, resultaat: 5, created_at: '2027-01-02T10:00:00Z' },
        ...['01-20', '01-27', '02-03', '02-10'].map((d, i) => ({ winkel_product_id: id, type: i % 2 ? 'verkoop_online' : 'verkoop_kassa', hoeveelheid: -7, resultaat: 40 - i * 7, created_at: `2027-${d}T10:00:00Z` })),
    ];
    const zonderMinimum = (over: Rij = {}) => mrHop({ drempel: null, par_niveau: null, voorraad: 3, ...over });

    it('geen minimum, wel geteld en verkocht: genoeg voor twee weken, met waar het vandaan komt', async () => {
        const { client } = nep({ producten: [zonderMinimum()], logboek: weken() });
        const { regels, zonderAantal } = await laadWinkelBestelling(client, 'org-1', NU);
        expect(regels[0]).toMatchObject({ herkomst: 'verkoop', verkocht_per_week: 7, nodig: 11, besteld: 24, eenheid_label: '1 krat (24)', minimum: null, mist: [] });
        expect(regels[0]!.uitleg).toBe('3 st. vrij · 7 st. per week verkocht (28 dagen) · genoeg voor twee weken → 11 st. nodig → 1 krat (24)');
        expect(zonderAantal).toEqual([]);
    });
    it('wat onderweg is gaat eraf; is er genoeg onderweg, dan niets', async () => {
        const lijnen = (n: number) => [{ winkel_product_id: 'p-mrhop', qty_ordered: n, qty_received: 0 }];
        const een = await laadWinkelBestelling(nep({ producten: [zonderMinimum()], logboek: weken(), lijnen: lijnen(5) }).client, 'org-1', NU);
        expect(een.regels[0]).toMatchObject({ nodig: 6, onderweg: 5 });
        expect((await laadWinkelBestelling(nep({ producten: [zonderMinimum()], logboek: weken(), lijnen: lijnen(24) }).client, 'org-1', NU)).regels).toEqual([]);
    });
    it('nooit geteld: geen aantal, wel dat de voorraad mist', async () => {
        const { regels, zonderAantal } = await laadWinkelBestelling(nep({ producten: [mrHop({ voorraad: null })], logboek: weken() }).client, 'org-1', NU);
        expect(regels).toEqual([]);
        expect(zonderAantal).toEqual([{ winkel_product_id: 'p-mrhop', naam: 'Mr. Hop', leverancier_id: 4, mist: ['voorraad'], uitleg: 'Nog niet geteld, dus er is niet te zeggen of dit op raakt.' }]);
    });
    it('zelf op de lijst gezet mag wel zonder telling; onbekend blijft onbekend en geen 0', async () => {
        const { regels } = await laadWinkelBestelling(nep({ producten: [zonderMinimum({ voorraad: null, bestel_handmatig: 10 })] }).client, 'org-1', NU);
        expect(regels[0]).toMatchObject({ herkomst: 'zelf', nodig: 10, besteld: 24, beschikbaar: null, minimum: null });
    });
    it('zonder prijs of leverancier staat het aantal er wel, met wat er mist', async () => {
        const { regels } = await laadWinkelBestelling(nep({ producten: [mrHop({ bestel_prijs_cents: null, leverancier_id: null })] }).client, 'org-1', NU);
        expect(regels[0]).toMatchObject({ herkomst: 'minimum', prijs_per_eenheid_eur: null, mist: ['prijs', 'leverancier'] });
    });
    it.each(['winkel_producten', 'winkel_artikel_slots', 'winkel_artikelen', 'inkoop_order_lines', 'winkel_voorraad_mutaties'])('kan %s niet gelezen worden, dan een fout en geen half voorstel', async (kapot) => {
        await expect(laadWinkelBestelling(nep({ producten: [mrHop()], logboek: weken(), kapot }).client, 'org-1', NU)).rejects.toThrow('kapot');
    });
    it('een bedrijf zonder winkel heeft geen tabel, en dat is geen fout', async () => {
        expect(await laadWinkelBestelling(nep({ producten: [], kapot: 'winkel_producten', code: '42P01' }).client, 'org-1', NU)).toEqual({ regels: [], zonderAantal: [] });
    });
    it('meer dan duizend producten: allemaal gelezen', async () => {
        const veel = Array.from({ length: 1_250 }, (_, i) => mrHop({ id: `p-${i}` }));
        expect((await laadWinkelBestelling(nep({ producten: veel }).client, 'org-1', NU)).regels).toHaveLength(1_250);
    });
});
