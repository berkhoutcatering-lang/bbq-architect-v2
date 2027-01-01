import { describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { keukenDatum, keukenOordeel } from './keukenDatum';

const V = '2026-12-31';
describe('naar de keuken', () => {
    it('mag als er niets over de datum is, ook zonder bekende pakjes', () => {
        expect(keukenOordeel([], V)).toEqual({ mag: true, letOp: null });
        expect(keukenOordeel(['2026-12-31', '2027-01-04'], V)).toEqual({ mag: true, letOp: null });
    });
    it('mag niet als alles over de datum is', () => expect(keukenOordeel(['2026-12-30', '2026-12-01'], V).mag).toBe(false));
    it('waarschuwt als een deel over de datum is', () => expect(keukenOordeel(['2026-12-30', '2027-01-04'], V)).toEqual({ mag: true, letOp: 'Kijk op het pakje: 1 van de 2 is over de datum.' }));
    it('mag niet als de datums niet te lezen zijn', async () => {
        const q: Record<string, unknown> = {}; for (const k of ['select', 'eq']) q[k] = () => q; q.limit = async () => ({ data: null, error: { message: 'stuk' } });
        expect((await keukenDatum({ from: () => q } as unknown as SupabaseClient, 'org', 'p', V)).mag).toBe(false);
    });
});
