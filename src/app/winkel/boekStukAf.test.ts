import { beforeEach, describe, expect, it, vi } from 'vitest';

/** Over de datum gaat nooit naar de keuken, ook niet als een oud scherm er nog om vraagt. */
const ID = '11111111-1111-4111-8111-111111111111';
const staat = vi.hoisted(() => ({ tht: '', leesfout: false, rpc: vi.fn() }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/voorraad/meldingen', () => ({ evalueerWinkelMeldingen: vi.fn() }));
vi.mock('@/lib/supabase-server', () => ({
    createServerSupabase: async () => ({
        auth: { getUser: async () => ({ data: { user: { id: 'gebruiker' } } }) },
        rpc: staat.rpc,
        from: (tabel: string) => {
            const q: Record<string, unknown> = {};
            for (const k of ['select', 'eq', 'limit']) q[k] = () => q;
            q.maybeSingle = async () => ({ data: { organization_id: 'org' }, error: null });
            q.in = async () => (tabel === 'winkel_stuks' && !staat.leesfout ? { data: [{ tht: staat.tht }], error: null } : { data: null, error: { message: 'stuk' } });
            return q;
        },
    }),
}));
import { boekStukAf, telPakjesSchoon } from './actions';

const dag = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

describe('pakje afboeken', () => {
    beforeEach(() => { staat.leesfout = false; staat.rpc.mockReset().mockResolvedValue({ data: { ok: true }, error: null }); });
    it('weigert de keuken als de datum voorbij is', async () => {
        staat.tht = dag(-3);
        expect(await boekStukAf({ stukIds: [ID], wat: 'naar_keuken' })).toEqual({ error: 'De datum is voorbij. Dit kan alleen nog weg.' });
        expect(staat.rpc).not.toHaveBeenCalled();
    });
    it('boekt niets af als de datum niet te lezen is', async () => {
        staat.leesfout = true;
        expect(await boekStukAf({ stukIds: [ID], wat: 'naar_keuken' })).toHaveProperty('error');
        expect(staat.rpc).not.toHaveBeenCalled();
    });
    it('laat weggooien altijd toe, en de keuken als de datum nog komt', async () => {
        staat.tht = dag(-3);
        await boekStukAf({ stukIds: [ID], wat: 'afgeschreven' });
        staat.tht = dag(2);
        await boekStukAf({ stukIds: [ID], wat: 'naar_keuken' });
        expect(staat.rpc).toHaveBeenCalledTimes(2);
    });
});

describe('schoon tellen', () => {
    beforeEach(() => { staat.rpc.mockReset(); });
    it('boekt in één keer, zonder derving per pakje, en geeft terug wat je opnieuw telt', async () => {
        staat.rpc.mockResolvedValue({ data: { afgeboekt: 1, al_weg: 0, opnieuw_tellen: [{ id: 'p', naam: 'Proefworst' }] }, error: null });
        expect(await telPakjesSchoon({ stukIds: [ID] })).toEqual({ data: { afgeboekt: 1, alWeg: 0, opnieuwTellen: [{ id: 'p', naam: 'Proefworst' }] } });
        expect(staat.rpc.mock.calls.map((c) => c[0])).toEqual(['winkel_stuks_schoon_tellen']);
    });
    it('zegt het als de databasefunctie er nog niet is, en boekt dan niets langs een omweg', async () => {
        staat.rpc.mockResolvedValue({ data: null, error: { code: 'PGRST202', message: 'niet gevonden' } });
        const r = await telPakjesSchoon({ stukIds: [ID] });
        expect('error' in r && r.error).toContain('Er is niets afgeboekt');
        expect(staat.rpc).toHaveBeenCalledTimes(1);
    });
});
