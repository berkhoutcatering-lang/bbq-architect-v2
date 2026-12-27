import { describe, expect, it, vi } from 'vitest';
import { zelfde } from './zelfde';
import { gooiWeg, lees, verstuurAlles, wachtOordelen, zetErbij, type Wachtend } from './wachtrij';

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
    it('uitgelogd of een storing: blijft staan en gaat later alsnog mee', async () => {
        const o = opslag(); zetErbij(o, w('a'));
        expect(await verstuurAlles(o, async () => ({ error: 'Je bent niet ingelogd.', later: true }))).toMatchObject({ gelukt: 0, over: [{ later: true }] });
        expect((await verstuurAlles(o, async () => ({ data: null }))).gelukt).toBe(1);
    });
    it('telt de oordelen van één proef die nog op het toestel staan', () => {
        const o = opslag(); zetErbij(o, { soort: 'oordeel', wat: 'x', invoer: { sleutel: 'a', proef_id: 'p' } }); zetErbij(o, w('b'));
        expect([wachtOordelen(o, 'p'), wachtOordelen(o, 'q')]).toEqual([1, 0]);
    });
    it('kapotte opslag is een lege rij, geen fout', () => expect(lees({ getItem: () => '{', setItem: () => {} })).toEqual([]));
});

describe('is een tweede poging dezelfde?', () => {
    const rij = { gram: 100, oordeel: { smaak: 5, geur: { a: 1, b: 2 } }, gemeten_at: '2027-01-04T08:00:00.000Z', invoer_seconden: 12, reden: null };
    it('andere volgorde, andere schrijfwijze van de tijd en een andere invultijd: ja', () => expect(zelfde(rij, { invoer_seconden: 40, oordeel: { geur: { b: 2, a: 1 }, smaak: 5 }, gram: '100', gemeten_at: '2027-01-04T08:00:00+00:00' })).toBe(true));
    it.each([{ gram: 101 }, { oordeel: { smaak: 5, geur: { a: 1, b: 3 } } }, { reden: 'x' }, { gemeten_at: '2027-01-04T08:00:01Z' }])('een andere waarde: nee (%j)', (o) => expect(zelfde(rij, { ...rij, ...o })).toBe(false));
});
