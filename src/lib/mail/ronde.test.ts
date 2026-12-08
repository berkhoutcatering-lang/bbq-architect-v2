import { describe, expect, it } from 'vitest';
import { conceptenNu, metSlot, naCron } from './ronde';

describe('naCron', () => {
    it('telt gelukt en mislukt', () => {
        expect(naCron([{ ok: true }, { ok: false, fout: 'verlopen' }, { ok: true }])).toEqual({ gebruikers: 3, gelukt: 2, mislukt: 1 });
        expect(naCron([])).toEqual({ gebruikers: 0, gelukt: 0, mislukt: 0 });
    });
});

describe('conceptenNu', () => {
    it('schrijft pas concepten als alle mail binnen is: tot dan gaat het tegoed bij Google naar ophalen', () => {
        expect(conceptenNu({ nogTeDoen: 0 }, 5)).toBe(5);
        expect(conceptenNu({ nogTeDoen: 120 }, 5)).toBe(0);
        expect(conceptenNu({ nogTeDoen: 0 }, 0)).toBe(0);
    });
});

describe('metSlot: één ophaalronde per gebruiker tegelijk', () => {
    const slot = (vrij: boolean, o: { teruggevenMislukt?: boolean } = {}) => {
        const log: string[] = [];
        return { log, claim: async (ms: number) => { log.push(`claim:${ms}`); return vrij; }, geefVrij: async () => { log.push('vrij'); if (o.teruggevenMislukt) throw new Error('database weg'); } };
    };

    it('loopt er al een ronde, dan begint deze niet: twee tegelijk vragen samen te veel van Gmail', async () => {
        const s = slot(false);
        let gedaan = false;
        expect(await metSlot(s, 60_000, async () => { gedaan = true; return 1; })).toEqual({ bezig: true });
        expect(gedaan).toBe(false);
        expect(s.log).toEqual(['claim:60000']);
    });
    it('is het vrij, dan doet hij het werk en geeft het slot daarna terug', async () => {
        const s = slot(true);
        expect(await metSlot(s, 60_000, async () => 'klaar')).toBe('klaar');
        expect(s.log).toEqual(['claim:60000', 'vrij']);
    });
    it('ook als het werk stukloopt komt het slot vrij', async () => {
        const s = slot(true);
        await expect(metSlot(s, 60_000, async () => { throw new Error('Gmail gaf 500'); })).rejects.toThrow('Gmail gaf 500');
        expect(s.log).toEqual(['claim:60000', 'vrij']);
    });
    it('lukt het teruggeven niet, dan telt de uitslag van het werk toch (het slot verloopt vanzelf)', async () => {
        const s = slot(true, { teruggevenMislukt: true });
        expect(await metSlot(s, 60_000, async () => 'klaar')).toBe('klaar');
    });
});
