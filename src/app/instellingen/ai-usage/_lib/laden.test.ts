import { describe, expect, it } from 'vitest';
import { laadGebruik } from './laden';

/* Alles verzonnen. De nepdatabase geeft net als de echte hooguit 1000 rijen per keer. */
const nep = (n: number, stuk?: string) => ({ from: (t: string) => {
    const rijen = Array.from({ length: n }, (_, i) => ({ id: i + 1, cost_eur_cents: 1, created_at: new Date(Date.UTC(2026, 11, 1, 0, i)).toISOString() }));
    const fout = t === stuk ? { message: 'storing' } : null, q: Record<string, unknown> = {};
    for (const k of ['select', 'eq', 'order']) q[k] = () => q;
    q.range = async (a: number, b: number) => ({ data: fout ? null : rijen.slice(a, Math.min(b + 1, a + 1000)), error: fout });
    q.maybeSingle = async () => ({ data: fout ? null : { plan: 'pro' }, error: fout });
    return q;
} }) as never;

describe('AI-gebruik laden', () => {
    it('telt alles mee, ook na 500 en na 1000, nieuwste eerst', async () => {
        const uit = await laadGebruik(nep(1504), 'o1');
        expect(uit).toMatchObject({ fout: false, plan: 'pro' });
        expect(uit.rijen.reduce((s, r) => s + r.cost_eur_cents, 0)).toBe(1504);
        expect(uit.rijen[0].id).toBe(1504);
    });
    it('een storing is een fout, geen nul euro', async () => {
        for (const t of ['ai_usage', 'organizations']) expect(await laadGebruik(nep(3, t), 'o1')).toEqual({ rijen: [], plan: null, fout: true });
    });
});
