import { beforeEach, describe, expect, it, vi } from 'vitest';

let stuk: string | null = null;
/* Alles verzonnen. */
const tabellen: Record<string, unknown[]> = { organization_members: [{ organization_id: 'o1' }], leveranciers: [{ id: 1, naam: 'Proefhandel' }, { id: 2, naam: 'Andere Proefhandel' }], org_price_mutations: [{ leverancier_id: 1 }, { leverancier_id: 1 }] };
vi.mock('@/lib/supabase-server', () => ({ createServerSupabase: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'u1' } } }) },
    from: (t: string) => {
        const uit = () => (t === stuk ? { data: null, error: { message: 'storing' } } : { data: tabellen[t], error: null }), q: Record<string, unknown> = {};
        for (const k of ['select', 'eq', 'is', 'order', 'limit', 'range']) q[k] = () => q;
        q.maybeSingle = async () => ({ data: tabellen[t][0], error: null });
        q.then = (ok: (x: unknown) => unknown) => Promise.resolve(uit()).then(ok);
        return q;
    },
}) }));
import { GET } from './route';

describe('lijst met leveranciers', () => {
    beforeEach(() => { stuk = null; vi.spyOn(console, 'error').mockImplementation(() => {}); });
    it('telt de wachtende prijzen per leverancier', async () => {
        expect((await (await GET()).json()).data.map((l: { pendingMutations: number }) => l.pendingMutations)).toEqual([2, 0]);
    });
    it('geeft de lijst ook als alleen de telling mislukt, met de telling als onbekend', async () => {
        stuk = 'org_price_mutations';
        const r = await GET();
        expect(r.status).toBe(200);
        expect((await r.json()).data).toMatchObject([{ naam: 'Proefhandel', pendingMutations: null }, { pendingMutations: null }]);
    });
    it('meldt een fout als de lijst zelf niet te lezen is', async () => {
        stuk = 'leveranciers';
        expect((await GET()).status).toBe(500);
    });
});
