import { describe, expect, it, vi } from 'vitest';
import { gooiWeg, lees, verstuurAlles, zetErbij, type Wachtend } from './wachtrij';

const opslag = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }; };
const w = (sleutel: string, waarde = '1'): Wachtend => ({ soort: 'meting', wat: 'x', invoer: { sleutel, waarde } });

describe('wachtrij op het toestel', () => {
    it('zonder verbinding blijft alles staan, daarna gaat het precies één keer mee', async () => {
        const o = opslag(); zetErbij(o, w('a')); zetErbij(o, w('b'));
        expect(await verstuurAlles(o, async () => { throw new Error('geen net'); })).toMatchObject({ gelukt: 0, over: [{ invoer: { sleutel: 'a' } }, { invoer: { sleutel: 'b' } }] });
        const verstuur = vi.fn(async () => ({ data: null }));
        expect((await verstuurAlles(o, verstuur)).gelukt).toBe(2);
        await verstuurAlles(o, verstuur);
        expect(verstuur).toHaveBeenCalledTimes(2);
    });
    it('dezelfde sleutel met een andere waarde overschrijft de eerste niet', () => {
        const o = opslag(); zetErbij(o, w('a', '5')); zetErbij(o, w('a', '9'));
        expect(lees(o)).toEqual([w('a', '5')]);
    });
    it('geweigerd blijft staan met de reden en houdt de rest niet op', async () => {
        const o = opslag(); zetErbij(o, w('a')); zetErbij(o, w('b'));
        const uit = await verstuurAlles(o, async (x) => (x.invoer.sleutel === 'a' ? { error: 'al ingevuld' } : { data: null }));
        expect(uit).toMatchObject({ gelukt: 1, over: [{ fout: 'al ingevuld' }] });
        gooiWeg(o, 'a');
        expect(lees(o)).toEqual([]);
    });
    it('kapotte opslag is een lege rij, geen fout', () => expect(lees({ getItem: () => '{', setItem: () => {} })).toEqual([]));
});
