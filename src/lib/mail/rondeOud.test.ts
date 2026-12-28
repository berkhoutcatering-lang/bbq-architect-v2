import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));

/* Alleen de volgorde binnen de ronde: elk onderdeel heeft zijn eigen testen. */
const log: string[] = [];
let ophalen = { nieuw: 1, afgehandeld: 0, eersteKeer: false, nogTeDoen: 0 };
let duur = 0;
let teDruk = false;
vi.mock('./opslag', () => ({ maakOpslag: () => ({}), maakSlot: () => ({ claim: async () => true, geefVrij: async () => { log.push('slot vrij'); } }) }));
vi.mock('./ophalen', () => ({ haalMailOp: async () => { log.push('ophalen'); vi.setSystemTime(Date.now() + duur); return ophalen; }, hersorteer: async () => { if (teDruk) throw new GmailTeDrukFout('Gmail gaf 429'); return { bekeken: 0, verplaatst: 0 }; } }));
vi.mock('./concepten', () => ({ schrijfOntbrekendeConcepten: async () => { log.push('concepten'); return { geschreven: 2 }; } }));
vi.mock('./sorteerAi', () => ({ kiesMapMetAi: async () => ({ map: 'overig', reden: '' }) }));
const telling = { stuk: null as Error | null };
vi.mock('./leerlogServer', () => ({ telGmailAntwoorden: async () => { log.push('leerlog'); if (telling.stuk) throw telling.stuk; return { geteld: 2 }; } }));
vi.mock('./oudeFacturen', () => ({ haalOudeFacturen: async () => { log.push('oud'); return { opgehaald: 3, facturen: 2, nogTeDoen: 0, mislukt: 0 }; } }));
import { GmailTeDrukFout } from './gmailApi';
import { mailRonde } from './ronde';

const ronde = (o = {}) => mailRonde({} as never, {} as never, { userId: 'u1', orgId: 'o1', maxConcepten: 5, maxMs: 200_000, ...o });

describe('mailRonde met oude facturen', () => {
    beforeEach(() => { vi.useFakeTimers(); log.length = 0; telling.stuk = null; duur = 0; teDruk = false; ophalen = { nieuw: 1, afgehandeld: 0, eersteKeer: false, nogTeDoen: 0 }; });
    afterEach(() => vi.useRealTimers());

    it('eerst de nieuwe mail en de concepten, dan pas de oude facturen, en alles binnen hetzelfde slot', async () => {
        expect(await ronde({ oudeFacturen: true })).toMatchObject({ concepten: 2, oud: { opgehaald: 3, facturen: 2 } });
        expect(log).toEqual(['ophalen', 'concepten', 'oud', 'slot vrij']);
    });
    it('de antwoorden uit Gmail na de concepten en vóór de oude facturen; niet als hij zelf het mailscherm opent', async () => {
        expect(await ronde({ leerlog: true, oudeFacturen: true })).toMatchObject({ concepten: 2, leerlog: { geteld: 2 }, oud: { opgehaald: 3 } });
        expect(log).toEqual(['ophalen', 'concepten', 'leerlog', 'oud', 'slot vrij']);
        log.length = 0;
        expect(await ronde()).not.toHaveProperty('leerlog');
        ophalen = { ...ophalen, nogTeDoen: 4 };
        await ronde({ leerlog: true });
        expect(log).not.toContain('leerlog');
    });
    it('gaat het tellen mis, dan gaan de oude facturen door; vroeg Google om rust, dan niet', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        telling.stuk = new Error('tabel weg');
        expect(await ronde({ leerlog: true, oudeFacturen: true })).toMatchObject({ concepten: 2, leerlog: { fout: 'tabel weg' }, oud: { opgehaald: 3 } });
        telling.stuk = new GmailTeDrukFout('Gmail gaf 429');
        log.length = 0;
        expect(await ronde({ leerlog: true, oudeFacturen: true })).toMatchObject({ concepten: 2, leerlog: { fout: 'Gmail gaf 429' } });
        expect(log).toEqual(['ophalen', 'concepten', 'leerlog', 'slot vrij']);
    });
    it('opent hij zelf het mailscherm, dan kijkt de ronde niet terug', async () => {
        expect(await ronde()).not.toHaveProperty('oud');
        expect(log).not.toContain('oud');
    });
    it('is er nog nieuwe mail te halen of is de tijd op, dan wacht het terugkijken tot morgen', async () => {
        ophalen = { ...ophalen, nogTeDoen: 4 };
        await ronde({ oudeFacturen: true });
        ophalen = { ...ophalen, nogTeDoen: 0 };
        duur = 200_001;
        await ronde({ oudeFacturen: true });
        expect(log).not.toContain('oud');
    });
    it('vroeg Google om rust, dan vraagt hij niet nog meer', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        teDruk = true;
        await ronde({ oudeFacturen: true, hersorteren: true });
        expect(log).toEqual(['ophalen', 'slot vrij']);
        vi.restoreAllMocks();
    });
});
