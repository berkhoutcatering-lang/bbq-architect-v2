import { describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { meldSpeedyPrijswijzigingen } from './prijscheck';

const ORG = 'org-1';

type Rij = Record<string, unknown>;

/** Een nagemaakte database: geeft per tabel vaste rijen terug en onthoudt wat er geschreven en gefilterd wordt. */
function nep(tabellen: Record<string, Rij[]>) {
    const log = {
        inserts: [] as { tabel: string; rij: Rij }[],
        updates: [] as { tabel: string; waarden: Rij; filters: Rij }[],
        /** Per leesvraag de tabel en of de organisatie als filter meeging. */
        vragen: [] as { tabel: string; org: unknown }[],
    };
    const from = (tabel: string) => {
        let soort: 'select' | 'insert' | 'update' = 'select';
        let waarden: Rij = {};
        let enkel = false;
        const filters: Rij = {};
        const q = {
            select: () => q,
            eq: (k: string, v: unknown) => { filters[k] = v; return q; },
            neq: () => q,
            not: () => q,
            in: (k: string, v: unknown[]) => { filters[`in:${k}`] = v; return q; },
            maybeSingle: () => { enkel = true; return q; },
            insert: (rij: Rij) => { soort = 'insert'; waarden = rij; return q; },
            update: (w: Rij) => { soort = 'update'; waarden = w; return q; },
            then: (ok: (v: unknown) => unknown, fout?: (e: unknown) => unknown) => {
                let uit: { data: unknown; error: null };
                if (soort === 'insert') { log.inserts.push({ tabel, rij: waarden }); uit = { data: null, error: null }; }
                else if (soort === 'update') { log.updates.push({ tabel, waarden, filters }); uit = { data: null, error: null }; }
                else {
                    log.vragen.push({ tabel, org: filters.organization_id });
                    let rijen = tabellen[tabel] ?? [];
                    for (const kolom of ['id', 'grondstof_id']) {
                        const lijst = filters[`in:${kolom}`] as unknown[] | undefined;
                        if (lijst) rijen = rijen.filter((r) => lijst.includes(r[kolom]));
                    }
                    uit = { data: enkel ? rijen[0] ?? null : rijen, error: null };
                }
                return Promise.resolve(uit).then(ok, fout);
            },
        };
        return q;
    };
    return { sb: { from } as unknown as SupabaseClient, log };
}

const kip = (over: Rij = {}): Rij => ({ id: 'g2', naam: 'Kipdij', prijs_per_kg_cents: 593, supplier_product_id: 77, gemelde_prijs_cents: null, ...over });
const leveranciersproduct = (prijs: number): Rij => ({
    id: 77, name: 'Kipdij zak 2 kg', supplier_id: 5, price_cents: prijs, unit: 'kg', package_size: null, package_unit: 'g', total_base_quantity: null, base_unit: 'g', last_updated_at: null,
});
/* € 1,75 incl. 9% = 160,55 ct ex. Bij € 7,60/kg kost hij 76 + 6 + 5 = 87 ct: marge 45,8%, onder de 50%. */
const kipKetjap: Rij = {
    id: 'p2', naam: 'Kipdij ketjap', tak: 'basis', status: 'actief', grondstof_id: 'g2', gram_rauw: 100, verpakking_cents: 5, prijs_incl_cents: 175, btw_pct: '9',
    seconden_per_stuk: 15, thuis_bereiden: null, notitie: null, bron: 'zelf', artikel_id: null,
};
const basis = (over: Record<string, Rij[]> = {}): Record<string, Rij[]> => ({
    speedy_grondstoffen: [kip()],
    supplier_products: [leveranciersproduct(760)],
    leveranciers: [{ id: 5, naam: 'Voorbeeld Groothandel' }],
    speedy_producten: [kipKetjap],
    speedy_product_bouwstenen: [{ product_id: 'p2', bouwsteen_id: 'b2', aantal: '1' }],
    speedy_bouwstenen: [{ id: 'b2', kosten_per_stuk_cents: 6 }],
    speedy_instellingen: [],
    ...over,
});

describe('meldSpeedyPrijswijzigingen', () => {
    it('zonder gekoppelde grondstof gebeurt er niets', async () => {
        const { sb, log } = nep(basis({ speedy_grondstoffen: [] }));
        expect(await meldSpeedyPrijswijzigingen(sb, ORG)).toBe(0);
        expect(log.inserts).toEqual([]);
        expect(log.vragen.map((v) => v.tabel)).toEqual(['speedy_grondstoffen']);
    });

    it('dezelfde prijs bij de leverancier: geen melding', async () => {
        const { sb, log } = nep(basis({ supplier_products: [leveranciersproduct(593)] }));
        expect(await meldSpeedyPrijswijzigingen(sb, ORG)).toBe(0);
        expect(log.inserts).toEqual([]);
        expect(log.updates).toEqual([]);
    });

    it('een nieuwe kiloprijs geeft één melding en raakt de prijs in Speedy niet aan', async () => {
        const { sb, log } = nep(basis());
        expect(await meldSpeedyPrijswijzigingen(sb, ORG)).toBe(1);
        expect(log.inserts).toHaveLength(1);
        expect(log.inserts[0].tabel).toBe('notifications');
        expect(log.inserts[0].rij).toMatchObject({
            organization_id: ORG, user_id: null, type: 'speedy_prijs',
            title: 'Prijs gewijzigd, 1 product onder de marge',
            body: 'Per kilo bij de leverancier: Kipdij € 5,93 → € 7,60. Onder de marge: Kipdij ketjap.',
            link: '/winkel/speedy?tab=grondstoffen',
        });
        /* Alleen onthouden wat gemeld is; prijs_per_kg_cents blijft van de gebruiker. */
        expect(log.updates).toEqual([{ tabel: 'speedy_grondstoffen', waarden: { gemelde_prijs_cents: 760 }, filters: { id: 'g2', organization_id: ORG } }]);
    });

    it('een prijs waarover al gemeld is komt niet nog een keer in de bel', async () => {
        const { sb, log } = nep(basis({ speedy_grondstoffen: [kip({ gemelde_prijs_cents: 760 })] }));
        expect(await meldSpeedyPrijswijzigingen(sb, ORG)).toBe(0);
        expect(log.inserts).toEqual([]);
    });

    it('verandert de prijs daarna opnieuw, dan komt er weer een melding', async () => {
        const { sb, log } = nep(basis({ speedy_grondstoffen: [kip({ gemelde_prijs_cents: 700 })] }));
        expect(await meldSpeedyPrijswijzigingen(sb, ORG)).toBe(1);
        expect(log.inserts).toHaveLength(1);
    });

    it('rekent met de marge van de organisatie', async () => {
        const { sb, log } = nep(basis({ speedy_instellingen: [{ uurloon_cents: 1500, min_marge_basis_pct: 40, min_marge_plus_pct: 55, min_marge_smoker_pct: 50, min_marge_inkoop_pct: 50 }] }));
        expect(await meldSpeedyPrijswijzigingen(sb, ORG)).toBe(1);
        expect(log.inserts[0].rij.title).toBe('Prijs gewijzigd, 0 producten onder de marge');
    });

    it('een leveranciersproduct zonder kiloprijs geeft geen melding', async () => {
        const { sb, log } = nep(basis({ supplier_products: [{ ...leveranciersproduct(760), unit: 'stuk', base_unit: null, package_unit: null }] }));
        expect(await meldSpeedyPrijswijzigingen(sb, ORG)).toBe(0);
        expect(log.inserts).toEqual([]);
    });

    it('de organisatie gaat op elke vraag expliciet mee', async () => {
        const { sb, log } = nep(basis());
        await meldSpeedyPrijswijzigingen(sb, ORG);
        expect(log.vragen.length).toBeGreaterThanOrEqual(6);
        expect(log.vragen.filter((v) => v.org !== ORG)).toEqual([]);
    });
});
