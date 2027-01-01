import { beforeEach, describe, expect, it } from 'vitest';
import { BEWAAR_MS, BEWAAR_TABELLEN, MAX_PER_STUK, bewaarStand, bleefOud, isVers, leesStand, oudsteStand, toontOud, wisToestel, zetEigenaar } from './toestel';

function maakDoos(max = Infinity) {
    const m = new Map<string, string>();
    return {
        m,
        get length() { return m.size; },
        key: (i: number) => [...m.keys()][i] ?? null,
        getItem: (k: string) => m.get(k) ?? null,
        removeItem: (k: string) => { m.delete(k); },
        setItem: (k: string, v: string) => {
            if ([...m.entries()].reduce((s, [a, b]) => s + (a === k ? 0 : b.length), 0) + v.length > max) throw new Error('vol');
            m.set(k, v);
        },
    };
}
let d = maakDoos();
beforeEach(() => { d = maakDoos(); zetEigenaar(null, d); zetEigenaar('u1', d); });

describe('de laatst bekende stand op het toestel', () => {
    it('bewaart en leest per bedrijf, met het tijdstip', () => {
        bewaarStand('o1', 'lijst', [1, 2], d, 1000);
        expect(leesStand('o1', 'lijst', d, 2000)).toEqual({ waarde: [1, 2], at: 1000 });
        expect(leesStand('o2', 'lijst', d, 2000)).toBeNull();
    });
    it('een andere gebruiker ziet niets en laat niets achter', () => {
        bewaarStand('o1', 'lijst', 'geheim', d);
        zetEigenaar('u2', d);
        expect(leesStand('o1', 'lijst', d)).toBeNull();
        expect(d.m.size).toBe(0);
    });
    it('uitloggen wist alles, maar niet wat van een ander onderdeel is', () => {
        d.setItem('iets-anders', 'x');
        bewaarStand('o1', 'lijst', 1, d);
        wisToestel(d);
        expect([...d.m.keys()]).toEqual(['iets-anders']);
        bewaarStand('o1', 'lijst', 1, d);
        expect(d.m.size).toBe(1);
    });
    it('te oud, uit de toekomst of kapot telt niet', () => {
        bewaarStand('o1', 'a', 1, d, 1000);
        expect(leesStand('o1', 'a', d, 1001 + BEWAAR_MS)).toBeNull();
        bewaarStand('o1', 'b', 1, d, 10_000_000);
        expect(leesStand('o1', 'b', d, 1000)).toBeNull();
        d.m.set([...d.m.keys()][0], '{kapot');
        expect(leesStand('o1', 'a', d, 1000)).toBeNull();
    });
    it('te groot wordt niet bewaard, en het oude gaat ook weg', () => {
        bewaarStand('o1', 'a', 'klein', d);
        bewaarStand('o1', 'a', 'x'.repeat(MAX_PER_STUK), d);
        expect(leesStand('o1', 'a', d)).toBeNull();
    });
    it('vol: het oudste maakt plaats', () => {
        d = maakDoos(1000);
        const nu = Date.now();
        bewaarStand('o1', 'oud', 'x'.repeat(600), d, nu - 5000);
        bewaarStand('o1', 'nieuw', 'y'.repeat(900), d, nu);
        expect(leesStand('o1', 'nieuw', d, nu)).not.toBeNull();
    });
    it('geen lonen, voorraadaantallen, instellingen of mail', () => {
        for (const t of ['personeel', 'time_logs', 'inventory', 'settings', 'mail_berichten']) expect(BEWAAR_TABELLEN.has(t)).toBe(false);
    });
});

describe('zeggen van wanneer de stand is', () => {
    it('de oudste telt, en een mislukte verversing blijft zichtbaar tot hij lukt', () => {
        toontOud('a', 200); toontOud('b', 100);
        expect(oudsteStand()).toEqual({ at: 100, mislukt: false });
        bleefOud('b');
        expect(oudsteStand()?.mislukt).toBe(true);
        isVers('b'); isVers('a');
        expect(oudsteStand()).toBeNull();
    });
});
