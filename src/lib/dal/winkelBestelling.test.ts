/**
 * Voorraad aan, V4: de bestellijst telt de kassa (V1) en de afhaaltas (V2) mee.
 *   beschikbaar = voorraad (de Toonbank heeft al afgeboekt) − gereserveerd
 *                 (betaalde orders, ook de afhaaltas, nog niet klaargezet)
 *   op de lijst als beschikbaar + onderweg ≤ minimum, aanvullen tot, in hele besteleenheden.
 */
import { describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { laadWinkelBestelRegels } from './winkelBestelling';

type Rij = Record<string, unknown>;

function nep(t: { producten: Rij[]; slots?: Rij[]; artikelen?: Rij[]; lijnen?: Rij[]; vrij?: Rij[] | null }) {
    const rpcs: string[] = [];
    const tabellen: Record<string, Rij[]> = {
        winkel_producten: t.producten,
        winkel_artikel_slots: t.slots ?? [],
        winkel_artikelen: t.artikelen ?? [],
        inkoop_order_lines: t.lijnen ?? [],
    };
    const client = {
        from(tabel: string) {
            const keten: Record<string, unknown> = {};
            for (const m of ['select', 'eq', 'or', 'in']) keten[m] = () => keten;
            keten.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: tabellen[tabel] ?? [], error: null }).then(ok);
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
