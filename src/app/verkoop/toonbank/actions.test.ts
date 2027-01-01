import { beforeEach, describe, expect, it, vi } from 'vitest';

const bron = vi.hoisted(() => ({ rpc: vi.fn(), rijen: [] as unknown[] }));
vi.mock('next/cache', () => ({ revalidatePath: () => {} }));
vi.mock('@/lib/toonbank/naAfloop', () => ({ naToonbankBoekingen: () => {} }));
vi.mock('./_lib/lid', () => ({
    toonbankLid: async () => {
        const q = { select: () => q, eq: () => q, in: async () => ({ data: bron.rijen, error: null }) };
        return { supabase: { from: () => q, rpc: bron.rpc }, orgId: 'org', user: { id: 'u' }, isAdmin: true };
    },
}));
import { handelBundelAf } from './actions';

const bon = (id: number) => ({ id, soort: 'bon', verwerk_status: 'conflict', fout_code: 'prijscode_niet_binnen', ontvangen_at: '2027-01-05T10:00:00Z', gat_voor: false, resultaat: { controles: [{ code: 'prijscode_niet_binnen', melding: 'proef' }] } });

describe('handelBundelAf', () => {
    beforeEach(() => { bron.rpc.mockReset(); bron.rijen = [bon(1), bon(2), bon(3)]; });
    it('handelt alles af en telt', async () => {
        bron.rpc.mockResolvedValue({ data: { status: 'opgelost' }, error: null });
        expect(await handelBundelAf({ ids: [1, 2, 3], reden: 'gezien' })).toEqual({ data: { afgehandeld: 3 } });
    });
    it('gaat het halverwege mis, dan blijft bekend hoeveel er al klaar zijn', async () => {
        bron.rpc.mockResolvedValueOnce({ data: { status: 'opgelost' }, error: null }).mockResolvedValueOnce({ data: { status: 'opgelost' }, error: null }).mockResolvedValueOnce({ data: null, error: { message: 'weg' } });
        expect(await handelBundelAf({ ids: [1, 2, 3], reden: 'gezien' })).toEqual({ data: { afgehandeld: 2, fout: 'weg' } });
    });
});
