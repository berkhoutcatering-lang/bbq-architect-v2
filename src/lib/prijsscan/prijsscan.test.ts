import { describe, expect, it, vi } from 'vitest';
import { centen, geldigeLink, isOpenbaarAdres, leesPrijs, magLezen } from './lezen';
import { leesLink, type Haal } from './ophalen';
import { aanDeBeurt, vreemdVerschil, webRijen, type BronRij } from './webprijzen';
import { prijsRonde } from './server';
import { marktprijs } from '@/lib/kantoor/publiceren/markt';

const ld = (o: unknown) => `<html><script type="application/ld+json">${JSON.stringify(o)}</script></html>`;
const prod = (offers: unknown) => ld({ '@type': 'Product', name: 'Proef', offers });

describe('prijs lezen', () => {
    it('leest gewone schrijfwijzen en weigert de rest', () => {
        expect(['3,19', '3.19', 3.19, '€ 3,19', '1.234', '1.234,50', '1,234.50', '4', 'EUR 5.5'].map(centen)).toEqual([319, 319, 319, 319, null, null, null, 400, 550]);
        expect(centen('234,50')).toBe(23450);
        expect(['', null, 'gratis', '-3', '0', '3,19 - 4,20'].map(centen)).toEqual([null, null, null, null, null, null]);
    });
    it('JSON-LD: aanbod, prijsblok, @graph en vanaf-prijs', () => {
        expect(leesPrijs(prod({ price: '3.50', priceCurrency: 'EUR' }))).toEqual({ ok: true, cents: 350 });
        expect(leesPrijs(prod([{ '@type': 'Offer', priceSpecification: [{ price: '3.50', priceCurrency: 'EUR' }] }]))).toEqual({ ok: true, cents: 350 });
        expect(leesPrijs(ld({ '@graph': [{ '@type': 'WebPage' }, { '@type': ['Product'], offers: { '@type': 'AggregateOffer', lowPrice: '3.50', highPrice: '3.50' } }] }))).toEqual({ ok: true, cents: 350 });
    });
    it('meta en microdata, in elke volgorde', () => {
        expect(leesPrijs('<meta content="4,25" property="product:price:amount"><meta property="product:price:currency" content="EUR">')).toEqual({ ok: true, cents: 425 });
        expect(leesPrijs(`<span content='4.25' itemprop='price'>4,25</span>`)).toEqual({ ok: true, cents: 425 });
    });
    it('kiest niet zelf tussen meer prijzen, behalve als de vorige er nog bij staat', () => {
        const h = prod([{ price: 3.5 }, { price: 19.5 }]);
        expect(leesPrijs(h)).toEqual({ ok: false, reden: 'er staan meer prijzen op de pagina', keuzes: [350, 1950] });
        expect(leesPrijs(h, 350)).toEqual({ ok: true, cents: 350 });
        expect(leesPrijs(h, 360).ok).toBe(false);
    });
    it('neemt nooit de prijs van een ander product, een andere munt of losse tekst', () => {
        expect(leesPrijs(ld({ '@type': 'ItemList', itemListElement: [{ '@type': 'Product', offers: { price: 9 } }] })).ok).toBe(false);
        expect(leesPrijs(ld({ '@type': 'Product', offers: { price: 4 }, isRelatedTo: { '@type': 'Product', offers: { price: 9 } } }))).toEqual({ ok: true, cents: 400 });
        expect(leesPrijs(prod({ price: 1290, priceCurrency: 'HUF' })).ok).toBe(false);
        expect(leesPrijs('<p>Nu voor € 3,50</p><script type="application/ld+json">{kapot</script>').ok).toBe(false);
    });
});

describe('netjes en veilig ophalen', () => {
    it('volgt robots.txt: langste regel wint', () => {
        const r = 'User-agent: Googlebot\nDisallow: /\n\nUser-agent: *\nDisallow: /winkelmand\nDisallow: /*?sort=\nAllow: /winkelmand/uitleg$ # mag';
        expect(['/product/x', '/winkelmand/1', '/winkelmand/uitleg', '/bier?sort=1'].map((p) => magLezen(r, p))).toEqual([true, false, true, false]);
        expect(magLezen('User-agent: a\nUser-agent: *\nDisallow: /', '/x')).toBe(false);
        expect(magLezen('User-agent: *\nDisallow:', '/x')).toBe(true);
    });
    it('opent geen interne adressen', () => {
        expect(['127.0.0.1', '10.0.0.1', '192.168.1.1', '172.20.0.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', 'fe80::1', 'fd00::1', '::ffff:127.0.0.1', '64:ff9b::a00:1', '2002:7f00:1::'].some(isOpenbaarAdres)).toBe(false);
        expect(['93.184.216.34', '2a00:1450:400e::1'].every(isOpenbaarAdres)).toBe(true);
        expect(['http://winkel.nl/x', 'https://127.0.0.1/x', 'https://localhost/x', 'https://a:b@winkel.nl', 'https://winkel.nl:8443/', 'https://nas.local/', 'https://[::1]/', 'geen link'].map(geldigeLink)).toEqual(Array(8).fill(null));
        expect(geldigeLink(' https://winkel.nl/bier?x=1#top ')?.href).toBe('https://winkel.nl/bier?x=1');
    });
    const web = (p: Record<string, { status?: number; tekst?: string; naar?: string }>): Haal => vi.fn(async (u) => ({ status: 200, tekst: '', naar: null, ...(p[u.href] ?? { status: 404 }) }));
    const goed = prod({ price: 3.5 });
    it('leest een pagina, ook na een omleiding', async () => {
        expect(await leesLink('https://a.nl/x', null, web({ 'https://a.nl/x': { status: 301, naar: 'https://b.nl/y' }, 'https://b.nl/y': { tekst: goed } }))).toEqual({ ok: true, cents: 350 });
    });
    it('stopt bij robots.txt, een omleiding naar binnen, en een verdwenen pagina', async () => {
        const dicht = web({ 'https://a.nl/robots.txt': { tekst: 'User-agent: *\nDisallow: /' }, 'https://a.nl/x': { tekst: goed } });
        expect((await leesLink('https://a.nl/x', null, dicht)).ok).toBe(false);
        expect(dicht).toHaveBeenCalledTimes(1);
        expect((await leesLink('https://a.nl/x', null, web({ 'https://a.nl/x': { status: 302, naar: 'http://169.254.169.254/' } }))).ok).toBe(false);
        expect(await leesLink('https://a.nl/x', null, web({}))).toMatchObject({ reden: 'de pagina bestaat niet meer' });
        expect(await leesLink('https://a.nl/x', null, web({ 'https://a.nl/robots.txt': { status: 503 }, 'https://a.nl/x': { tekst: goed } }))).toMatchObject({ ok: false });
    });
});

const bron = (o: Partial<BronRij>): BronRij => ({ bier: 'proefbrouwer blond', winkel: 'a.nl', url: 'https://a.nl/x', prijs_cents: 350, inhoud_cl: 33, gezien_op: '2026-12-20', ...o });
const blond = { id: 'p1', naam: 'Proefbrouwer · Blond', winkelprijs_incl_cents: 400, eenheid: 'stuk' };

describe('vergelijken', () => {
    it('neemt per link de laatste prijs en onthoudt de vorige', () => {
        const [r] = webRijen([blond], [bron({ gezien_op: '2026-12-13', prijs_cents: 325 }), bron({}), bron({ url: 'https://b.nl/x', winkel: 'b.nl', prijs_cents: 300 })], '2026-12-31');
        expect(r).toMatchObject({ laag: 300, hoog: 350, verschil: 75 });
        expect(r.links.map((l) => [l.winkel, l.cents, l.vorigeCents])).toEqual([['b.nl', 300, null], ['a.nl', 350, 325]]);
    });
    it('oud telt niet mee, gestopt verdwijnt, dubbele naam koppelt niet', () => {
        expect(webRijen([blond], [bron({ gezien_op: '2026-11-01' })], '2026-12-31')[0]).toMatchObject({ laag: null, verschil: null });
        expect(webRijen([blond], [bron({ gestopt: true })], '2026-12-31')).toEqual([]);
        expect(webRijen([blond, { ...blond, id: 'p2' }], [bron({})], '2026-12-31')).toEqual([]);
    });
    it('na een week aan de beurt; lukt het lang niet, dan nog maar één keer per vier weken', () => {
        const op = (d: string) => aanDeBeurt([bron({ gezien_op: d })], '2026-12-31', 9).length;
        expect([op('2026-12-25'), op('2026-12-24'), op('2026-12-03'), op('2026-12-02'), op('2026-11-05')]).toEqual([0, 1, 1, 0, 1]);
    });
    it('ziet een andere verpakking', () => expect([vreemdVerschil(300, 360), vreemdVerschil(300, 1800), vreemdVerschil(300, 150)]).toEqual([false, true, true]));
    it('de leidraad voor een nieuw bier telt elke winkel één keer', () => {
        const m = (winkel: string, prijs_cents: number, gezien_op: string) => ({ winkel, prijs_cents, gezien_op });
        expect(marktprijs([m('Mister Hop', 350, '2026-12-01'), m('Mister Hop', 375, '2026-12-20')])).toBe(375);
        expect(marktprijs([m('A', 400, '2026-12-20'), m('A', 380, '2026-12-01')])).toBeNull();
    });
});

describe('de vaste ronde', () => {
    it('schrijft alleen wat gelezen is en meldt de rest', async () => {
        const rijen = [bron({}), bron({ url: 'https://b.nl/x', winkel: 'b.nl' }), bron({ url: 'https://c.nl/x', winkel: 'c.nl' }), bron({ url: 'https://d.nl/x', winkel: 'd.nl', gezien_op: '2026-12-30' })].map((r) => ({ ...r, organization_id: 'o1' }));
        const geschreven: Record<string, unknown>[] = [];
        const q: Record<string, unknown> = {};
        for (const k of ['select', 'gte', 'eq', 'order']) q[k] = () => q;
        q.range = async () => ({ data: rijen, error: null });
        q.upsert = async (r: Record<string, unknown>) => { geschreven.push(r); return { error: null }; };
        const haal: Haal = async (u) => u.pathname === '/robots.txt' ? { status: 404, tekst: '', naar: null } : u.hostname === 'a.nl' ? { status: 200, tekst: prod({ price: 3.75 }), naar: null } : u.hostname === 'b.nl' ? { status: 200, tekst: prod({ price: 21 }), naar: null } : { status: 404, tekst: '', naar: null };
        const r = await prijsRonde({ from: () => q } as never, '2026-12-31', { haal, pauzeMs: 0 });
        expect(r).toMatchObject({ gelezen: 1, veranderd: 1 });
        expect(r.nietGelukt.map((x) => x.winkel).sort()).toEqual(['b.nl', 'c.nl']);
        expect(geschreven).toEqual([{ organization_id: 'o1', bier: 'proefbrouwer blond', winkel: 'a.nl', url: 'https://a.nl/x', prijs_cents: 375, inhoud_cl: 33, gezien_op: '2026-12-31' }]);
    });
});
