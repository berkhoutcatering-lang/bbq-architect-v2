import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const GEWOON = 'Mozilla/5.0 Chrome/156.0 Safari/537.36';

function browser(o: { host?: string; pad?: string; zoek?: string; ua?: string; opslagStuk?: boolean } = {}) {
    const opslag = new Map<string, string>();
    vi.stubGlobal('window', {
        location: { hostname: o.host ?? 'bbq.voorbeeld.nl', pathname: o.pad ?? '/events', search: o.zoek ?? '' },
        sessionStorage: {
            getItem: (k: string) => { if (o.opslagStuk) throw new Error('dicht'); return opslag.get(k) ?? null; },
            setItem: (k: string, v: string) => { if (o.opslagStuk) throw new Error('dicht'); opslag.set(k, v); },
        },
    });
    vi.stubGlobal('navigator', { userAgent: o.ua ?? GEWOON, webdriver: false });
}

describe('melden vanuit de browser', () => {
    const post = vi.fn(async (_pad: string, _o: { body: string }) => new Response('{}'));
    const verstuurd = (n = 0) => ({ pad: post.mock.calls[n][0], body: JSON.parse(post.mock.calls[n][1].body) });
    let m: typeof import('./melden');
    beforeEach(async () => { vi.resetModules(); post.mockClear(); vi.stubGlobal('fetch', post); browser(); m = await import('./melden'); });
    afterEach(() => vi.unstubAllGlobals());

    it('stuurt een fout in de vorm die de server verwacht', () => {
        m.meldFout({ message: 'Kapot', stack: 'at x', digest: '99' });
        expect(verstuurd()).toEqual({ pad: '/api/error-log', body: { message: 'Kapot', stack: 'at x', digest: '99', page: '/events', test: false } });
    });
    it('dezelfde fout op hetzelfde scherm één keer, en hooguit twintig per bezoek', () => {
        m.meldFout({ message: 'a' }); m.meldFout({ message: 'a' });
        expect(post).toHaveBeenCalledTimes(1);
        for (let i = 0; i < 50; i++) m.meldFout({ message: `b${i}` });
        expect(post).toHaveBeenCalledTimes(20);
    });
    it('gooit nooit zelf een fout', () => {
        vi.stubGlobal('fetch', () => { throw new Error('geen net'); });
        for (const e of [{}, null, undefined, 4, { message: 5, stack: 6 }]) expect(() => m.meldFout(e)).not.toThrow();
    });
    it('een gegooide tekst blijft leesbaar', () => {
        m.meldFout('mis');
        expect(verstuurd().body.message).toBe('mis');
    });
    it('zoekbalk: begin en eind, zonder de zoektekst', () => {
        m.telZoekroute('/events/12', '/klanten?zoek=Jan%20Jansen', 'klant');
        expect(verstuurd()).toEqual({ pad: '/api/activity', body: { action: 'zoekbalk', page: '/events/ID', metadata: { naar: '/klanten', soort: 'klant' }, test: false } });
        expect(post.mock.calls[0][1].body).not.toMatch(/jan/i);
    });
    it('?test=1 blijft gelden tot het tabblad dicht gaat', () => {
        expect(m.isTestbezoek()).toBe(false);
        window.location.search = '?test=1';
        expect(m.isTestbezoek()).toBe(true);
        window.location.search = '';
        expect(m.isTestbezoek()).toBe(true);
    });
    it('een build op de eigen computer is altijd een test', () => {
        browser({ host: 'localhost' });
        expect(m.isTestbezoek()).toBe(true);
    });
    it('herkent het paneel van Claude, ook als opslag geblokkeerd is', () => {
        browser({ ua: 'Mozilla/5.0 Claude/19.3 Chrome/156.0', opslagStuk: true });
        expect(m.isTestbezoek()).toBe(true);
        browser({ opslagStuk: true });
        expect(m.isTestbezoek()).toBe(false);
    });
});
