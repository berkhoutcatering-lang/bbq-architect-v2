import { expect, it, vi } from 'vitest';
const rijen = vi.hoisted(() => ({ data: [] as { cost_eur_cents: number }[] }));
vi.mock('@/lib/aiCostCap', () => ({ checkAiCap: async () => ({ status: 'ok' }) }));
vi.mock('@/lib/alles', () => ({ alles: async () => ({ data: rijen.data, error: null }) }));
import { poortVraag } from './poort';
import { chefRem, maandRem } from './rem';

it('een controle van een halve cent telt mee, in de vraag en in de maandrem', async () => {
    expect((await poortVraag('x', null, async () => ({ json: { soort: 'vak' }, tekst: '', kostenCents: 0 }), 'm')).kostenCents).toBe(1);
    rijen.data = Array.from({ length: maandRem() * 100 }, () => ({ cost_eur_cents: 0 }));
    expect(await chefRem({} as never, 'o', 0.01)).toMatch(/maandrem/);
    rijen.data = [];
    expect(await chefRem({} as never, 'o', 0.01)).toBeNull();
});
