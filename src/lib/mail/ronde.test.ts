import { afterEach, describe, expect, it, vi } from 'vitest';
import { GmailToegangFout } from '@/lib/souschef/gmail';
import { GmailTeDrukFout } from './gmailApi';
import { conceptenNu, metSlot, naCron, probeerHersorteren } from './ronde';

describe('naCron', () => {
    it('telt gelukt en mislukt', () => {
        expect(naCron([{ ok: true }, { ok: false, fout: 'verlopen' }, { ok: true }])).toEqual({ gebruikers: 3, gelukt: 2, mislukt: 1, fouten: ['verlopen'] });
        expect(naCron([])).toEqual({ gebruikers: 0, gelukt: 0, mislukt: 0, fouten: [] });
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

describe('probeerHersorteren: opnieuw sorteren is extra', () => {
    afterEach(() => vi.restoreAllMocks());
    it('mislukt het, dan telt de ophaalronde gewoon; de fout staat in het logboek en de volgende ronde probeert het weer', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        await expect(probeerHersorteren(async () => { throw new Error('database weg'); })).resolves.toBe(true);
        expect(console.error).toHaveBeenCalledWith('[mail/hersorteren]', 'database weg');
    });
    it('vroeg Google om rust, dan zegt hij dat: de ronde schrijft dan geen concepten meer, want ook die vragen Gmail', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        await expect(probeerHersorteren(async () => { throw new GmailTeDrukFout('Gmail gaf 429'); })).resolves.toBe(false);
        await expect(probeerHersorteren(async () => ({ bekeken: 3, verplaatst: 0 }))).resolves.toBe(true);
    });
    it('is de koppeling met Gmail weg, dan moet het scherm dat weten', async () => {
        await expect(probeerHersorteren(async () => { throw new GmailToegangFout(); })).rejects.toThrow(GmailToegangFout);
    });
    it('gaat het goed, dan meldt hij alleen iets als er mail is verplaatst', async () => {
        const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
        await probeerHersorteren(async () => ({ bekeken: 0, verplaatst: 0 }));
        expect(log).not.toHaveBeenCalled();
        await probeerHersorteren(async () => ({ bekeken: 99, verplaatst: 12 }));
        expect(log).toHaveBeenCalledWith('[mail/hersorteren]', '12 van 99 mails naar een ander mapje');
    });
});
