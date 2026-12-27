import type { SupabaseClient } from '@supabase/supabase-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const plafond = vi.hoisted(() => ({ status: 'ok' }));
vi.mock('@/lib/aiCostCap', () => ({ checkAiCap: vi.fn(async () => plafond) }));
import { laadChef, verberg, type ChefData } from './laden';
import { chefAan, chefRem, maandRem } from './rem';

/** Een namaakdatabase: per tabel vaste rijen of een fout. */
function nep(tabellen: Record<string, unknown[]>, fout?: { code?: string; message: string }) {
    const vraag = (tabel: string) => {
        const q: Record<string, unknown> = {};
        for (const k of ['select', 'eq', 'gte', 'order']) q[k] = () => q;
        q.range = async (van: number, tot: number) => (fout ? { data: null, error: fout } : { data: (tabellen[tabel] ?? []).slice(van, tot + 1), error: null });
        return q;
    };
    return { from: vraag } as unknown as SupabaseClient;
}

describe('de rem op geld', () => {
    beforeEach(() => { plafond.status = 'ok'; vi.stubEnv('CHEF_MAAND_EUR', '5'); });
    afterEach(() => vi.unstubAllEnvs());
    const uitgegeven = (cent: number) => nep({ ai_usage: [{ cost_eur_cents: cent }] });

    it('laat door zolang er ruimte is, en houdt tegen als de volgende vraag eroverheen gaat', async () => {
        expect(await chefRem(uitgegeven(400), 'org', 0.1)).toBeNull();
        expect(await chefRem(uitgegeven(495), 'org', 0.1)).toContain('maandrem');
    });
    it('telt ook wat na de eerste duizend regels komt', async () => expect(await chefRem(nep({ ai_usage: Array(1500).fill({ cost_eur_cents: 0.4 }) }), 'org', 0.01)).toContain('maandrem'));
    it('is het verbruik niet te lezen, dan is het nee', async () => expect(await chefRem(nep({}, { message: 'weg' }), 'org', 0.1)).toContain('niet te lezen'));
    it('het plafond van de hele app gaat voor', async () => { plafond.status = 'hard_block'; expect(await chefRem(uitgegeven(0), 'org', 0.1)).toContain('AI-budget'); });
    it('een onleesbare rem wordt de standaard, nul is nul', () => expect([maandRem('veel'), maandRem(''), maandRem('-3'), maandRem('0'), maandRem('2,50')]).toEqual([5, 5, 5, 0, 2.5]));
    it('staat alleen aan bij precies ja en met een sleutel', () => {
        vi.stubEnv('ANTHROPIC_API_KEY', 'test');
        const stand = ['ja', 'JA', 'true', ''].map((w) => { vi.stubEnv('CHEF_AAN', w); return chefAan(); });
        vi.stubEnv('CHEF_AAN', 'ja'); vi.stubEnv('ANTHROPIC_API_KEY', '');
        expect([...stand, chefAan()]).toEqual([true, false, false, false, false]);
    });
});

describe('laden', () => {
    const score = (id: string, proef_id: string, proever: string) => ({ id, proef_id, proever, score: 9 });
    it('houdt scores van een lopende proef achter, maar zegt wel wie al proefde', async () => {
        const d = await laadChef(nep({ chef_proeven: [{ id: 'loopt', status: 'bezig' }, { id: 'open', status: 'onthuld' }], chef_beoordelingen: [score('1', 'loopt', 'Jan'), score('2', 'loopt', 'jan'), score('3', 'open', 'Piet')] }), 'org');
        expect(d.beoordelingen.map((b) => b.id)).toEqual(['3']);
        expect(d.geproefd).toEqual({ loopt: ['Jan'], open: ['Piet'] });
    });
    describe('welk bakje uit welke partij komt', () => {
        const basis = (o: object = {}) => ({
            ontbreekt: false, producten: [], versies: [], regels: [], varianten: [], voorspellingen: [], beoordelingen: [], besluiten: [], standen: [], controles: [], geproefd: {}, verborgen: {}, lopend: {},
            proeven: [{ id: 'x', status: 'bezig' }], runs: [{ id: 'r', status: 'klaar', nummer: 'R' }, { id: 'later', status: 'klaar', nummer: 'L' }],
            porties: [{ id: 'geheim', run_id: 'r', proef_id: 'x', code: '417' }, { id: 'vrij', run_id: 'r', proef_id: null, code: '862' }],
            metingen: [{ id: 'm1', run_id: 'r', portie_id: 'geheim' }, { id: 'm2', run_id: 'r', portie_id: null }],
            afwijkingen: [{ id: 'a', run_id: 'r', portie_id: 'geheim', veiligheid: false, afgesloten_at: null, wat: 'gelekt' }],
            afstamming: [{ id: 'k', van_run_id: null, van_portie_id: 'geheim', naar_run_id: 'later', gram: 50 }], ...o,
        }) as unknown as ChefData;
        it('blijft weg zolang er geproefd wordt, het aantal en de keten blijven', () => {
            const d = verberg(basis());
            for (const verboden of ['417', 'geheim', 'm1']) expect(JSON.stringify(d)).not.toContain(verboden);
            expect(d).toMatchObject({ verborgen: { r: 1 }, lopend: { x: { aantal: 1, onveilig: null } }, afstamming: [{ van_run_id: 'r', naar_run_id: 'later' }], afwijkingen: [{ wat: 'gelekt' }] });
        });
        it('klaar met proeven: alles weer zichtbaar', () => expect(verberg(basis({ proeven: [{ id: 'x', status: 'onthuld' }] })).porties).toHaveLength(2));
        it.each([['open melding', { afwijkingen: [{ id: 'a', run_id: 'r', portie_id: null, veiligheid: true, afgesloten_at: null, wat: 'bol' }] }], ['ingetrokken', { runs: [{ id: 'r', status: 'ingetrokken', nummer: 'R', ingetrokken_reden: 'x' }, { id: 'later', status: 'klaar', nummer: 'L' }] }]])('%s: veiligheid gaat voor blind, elk bakje is te vinden', (_, o) => {
            const d = verberg(basis(o));
            expect(d.porties).toHaveLength(2);
            expect(d.lopend.x.onveilig).toBeTruthy();
        });
    });
    it('zonder tabellen is hij leeg, bij een andere fout stopt hij', async () => {
        expect((await laadChef(nep({}, { code: 'PGRST205', message: 'x' }), 'org')).ontbreekt).toBe(true);
        await expect(laadChef(nep({}, { code: '500', message: 'stuk' }), 'org')).rejects.toThrow('stuk');
    });
});
