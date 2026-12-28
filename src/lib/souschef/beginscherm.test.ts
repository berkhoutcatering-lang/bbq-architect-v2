// De souschef als eigen app op het beginscherm. Elke telefoon doet dat anders: Android kan het met
// één tik, een iPhone alleen via de deelknop van Safari, en vanuit de BBQ Architect-app zelf kan het
// niet (daar is geen deelknop). De knop moet dus weten in welke situatie hij staat.
import { describe, expect, it } from 'vitest';
import { beginschermWijze, magInstallatiebalk, safariLink, startPad, BEGINSCHERM_PAD } from './beginscherm';

const los = { standalone: false, startPad: '/souschef', ios: false, prompt: false };

describe('beginschermWijze', () => {
    it('geopend vanaf het eigen icoon: staat er al', () => {
        expect(beginschermWijze({ ...los, standalone: true, ios: true })).toBe('staat-er-al');
        expect(beginschermWijze({ ...los, standalone: true, startPad: '/souschef?x=1' })).toBe('staat-er-al');
    });
    it('in de BBQ Architect-app (begon op een andere pagina): eerst naar de gewone browser', () => {
        expect(beginschermWijze({ ...los, standalone: true, startPad: '/', ios: true })).toBe('andere-browser');
        expect(beginschermWijze({ ...los, standalone: true, startPad: '/voorraad/winkel' })).toBe('andere-browser');
    });
    it('als app geopend maar onbekend waar het begon: geen "staat er al" beweren', () => {
        expect(beginschermWijze({ ...los, standalone: true, startPad: null })).toBe('andere-browser');
    });
    it('de browser biedt installeren aan: één tik', () => {
        expect(beginschermWijze({ ...los, prompt: true })).toBe('direct');
        expect(beginschermWijze({ ...los, prompt: true, startPad: '/' })).toBe('direct');
    });
    it('iPhone in de browser: uitleg met de deelknop', () => {
        expect(beginschermWijze({ ...los, ios: true })).toBe('iphone');
    });
    it('anders: uitleg met het menu van de browser', () => {
        expect(beginschermWijze(los)).toBe('browsermenu');
    });
    it('een pad dat alleen op souschef lijkt telt niet', () => {
        expect(beginschermWijze({ ...los, standalone: true, startPad: '/souschef-oud' })).toBe('andere-browser');
    });
});

describe('startPad', () => {
    function kluis(begin: Record<string, string> = {}) {
        const m = new Map(Object.entries(begin));
        return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); } };
    }
    it('onthoudt de eerste pagina van dit bezoek en verandert daarna niet', () => {
        const k = kluis();
        expect(startPad(k, '/')).toBe('/');
        expect(startPad(k, '/souschef')).toBe('/');
    });
    it('zonder opslag: onbekend', () => {
        expect(startPad(null, '/souschef')).toBeNull();
        expect(startPad({ getItem: () => { throw new Error('dicht'); }, setItem: () => {} }, '/souschef')).toBeNull();
    });
});

describe('safariLink', () => {
    it('opent dezelfde pagina in Safari, met de uitleg meteen open', () => {
        expect(BEGINSCHERM_PAD).toBe('/souschef?beginscherm=1');
        expect(safariLink('https://voorbeeld.nl')).toBe('x-safari-https://voorbeeld.nl/souschef?beginscherm=1');
    });
});

describe('de balk om BBQ Architect te installeren', () => {
    it('niet over de knop Klaar met tellen, en niet bij de souschef', () => {
        expect(['/m/uitpakken', '/m/uitpakken/abc', '/souschef', '/souschef/x'].map(magInstallatiebalk)).toEqual([false, false, false, false]);
        expect(['/', '/m', '/m/uitpakkenlijst', null, undefined].map(magInstallatiebalk)).toEqual([true, true, true, true, true]);
    });
});
