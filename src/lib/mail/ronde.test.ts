import { afterEach, describe, expect, it, vi } from 'vitest';
import { beoordeel } from '@/lib/cron/logboek';
import { GmailToegangFout } from '@/lib/souschef/gmail';
import { GmailTeDrukFout } from './gmailApi';
import { conceptenNu, metSlot, naCron, probeerHersorteren, probeerOudeFacturen } from './ronde';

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

describe('probeerOudeFacturen: terugkijken is extra', () => {
    afterEach(() => vi.restoreAllMocks());
    it('geeft door wat er is opgehaald', async () => {
        const uit = { opgehaald: 12, facturen: 7, nogTeDoen: 3, mislukt: 0 };
        await expect(probeerOudeFacturen(async () => uit)).resolves.toEqual(uit);
    });
    it('mislukt het, dan telt de ronde gewoon; de reden gaat wel mee, zodat het niet stil blijft mislukken', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        await expect(probeerOudeFacturen(async () => { throw new GmailTeDrukFout('Gmail gaf 429'); })).resolves.toEqual({ fout: 'Gmail gaf 429' });
        expect(console.error).toHaveBeenCalledWith('[mail/oude-facturen]', 'Gmail gaf 429');
    });
    it('is de koppeling met Gmail weg, dan moet het scherm dat weten', async () => {
        await expect(probeerOudeFacturen(async () => { throw new GmailToegangFout(); })).rejects.toThrow(GmailToegangFout);
    });
});

describe('naCron met oude facturen', () => {
    it('telt per gebruiker op wat er is teruggehaald; is er niets te melden, dan staat het er niet bij', () => {
        const uit = naCron([{ ok: true, oud: { opgehaald: 12, facturen: 7, nogTeDoen: 3, mislukt: 0 } }, { ok: true, oud: { opgehaald: 1, facturen: 0, nogTeDoen: 0, mislukt: 0 } }]);
        expect(uit).toMatchObject({ gelukt: 2, oude_facturen: { opgehaald: 13, facturen: 7, nogTeDoen: 3, mislukt: 0 } });
        expect(beoordeel(200, uit)).toEqual({ gelukt: true, melding: null });
        expect(naCron([{ ok: true, oud: { opgehaald: 0, facturen: 0, nogTeDoen: 0, mislukt: 0 } }])).not.toHaveProperty('oude_facturen');
    });
    it('lukte het terugkijken niet, dan zegt Onderhoud dat, met de reden: anders merkt niemand dat er facturen ontbreken', () => {
        const stuk = naCron([{ ok: true, oud: { fout: 'Gmail gaf 429' } }]);
        expect(stuk).toMatchObject({ gelukt: 1, mislukt: 0 });
        expect(beoordeel(200, stuk)).toEqual({ gelukt: false, melding: 'Nieuwe mail is binnen. Oude facturen ophalen lukte niet: Gmail gaf 429' });
        expect(beoordeel(200, naCron([{ ok: true, oud: { opgehaald: 5, facturen: 5, nogTeDoen: 0, mislukt: 2 } }])).melding).toBe('Nieuwe mail is binnen. Oude facturen ophalen lukte niet: 2 mails niet op te halen');
    });
    it('mislukte de gewone ronde ook, dan staat dat voorop', () => {
        expect(beoordeel(200, naCron([{ ok: false, fout: 'verlopen' }, { ok: true, oud: { fout: 'Gmail gaf 429' } }])).melding).toMatch(/^1 van 2 mislukt: verlopen/);
    });
});

describe('naCron met het tellen van antwoorden uit Gmail', () => {
    it('telt op, en zwijgt als er niets was', () => {
        expect(naCron([{ ok: true, leerlog: { geteld: 2 } }, { ok: true, leerlog: { geteld: 1 } }])).toMatchObject({ gelukt: 2, leerlog: { geteld: 3 } });
        expect(naCron([{ ok: true, leerlog: { geteld: 0 } }])).not.toHaveProperty('leerlog');
    });
    it('gaat het mis, dan staat dat in Onderhoud, ook samen met de oude facturen', () => {
        expect(beoordeel(200, naCron([{ ok: true, leerlog: { fout: 'tabel weg' } }])).melding).toBe('Nieuwe mail is binnen. Antwoorden uit Gmail tellen lukte niet: tabel weg');
        expect(beoordeel(200, naCron([{ ok: true, leerlog: { geteld: 4, mislukt: 1 } }])).melding).toBe('Nieuwe mail is binnen. Antwoorden uit Gmail tellen lukte niet: 1 gesprek niet te lezen');
        expect(beoordeel(200, naCron([{ ok: true, leerlog: { fout: 'x' }, oud: { fout: 'y' } }])).melding).toBe('Nieuwe mail is binnen. Oude facturen ophalen lukte niet: y. Antwoorden uit Gmail tellen lukte niet: x');
    });
});
