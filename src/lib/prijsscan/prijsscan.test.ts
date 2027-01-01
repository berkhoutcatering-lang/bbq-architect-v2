import { describe, expect, it, vi } from 'vitest';
import { centen, geldigeLink, isOpenbaarAdres, leesPrijs, magLezen } from './lezen';
import { leesLink, type Haal } from './ophalen';
import { aanDeBeurt, losseLinks, vreemdVerschil, webRijen, type BronRij } from './webprijzen';
import { AL_VANDAAG, prijsRonde, schrijfPrijs } from './server';
import { leesMarkt, marktprijs } from '@/lib/kantoor/publiceren/markt';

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

describe('aanbiedingen en prijzen per gewicht', () => {
    const spec = (price: number, o = {}) => ({ '@type': 'UnitPriceSpecification', price, priceCurrency: 'EUR', ...o });
    it('neemt de actieprijs, ook als de oude prijs die van vorige keer is', () => {
        for (const soort of ['https://schema.org/ListPrice', 'https://schema.org/StrikethroughPrice', 'ListPrice']) {
            expect(leesPrijs(prod({ priceSpecification: [spec(3.99, { priceType: soort }), spec(2.99)] }), 399)).toEqual({ ok: true, cents: 299 });
        }
        expect(leesPrijs('<meta property="product:price:amount" content="3.99"><meta property="product:sale_price:amount" content="2.99">', 399)).toEqual({ ok: true, cents: 299 });
    });
    it('kiest niet bij twee prijzen in één aanbod, ook niet de vorige', () => {
        expect(leesPrijs(prod({ priceSpecification: [spec(3.99), spec(2.99)] }), 399)).toMatchObject({ ok: false, keuzes: [299, 399] });
    });
    it('ziet een prijs per 100 gram niet als de prijs van het pak', () => {
        const per100 = spec(1.5, { referenceQuantity: { value: 100, unitCode: 'GRM' } });
        expect(leesPrijs(prod({ priceSpecification: [spec(4.5), per100] }))).toEqual({ ok: true, cents: 450 });
        expect(leesPrijs(prod({ priceSpecification: per100 }))).toMatchObject({ ok: false, keuzes: [150] });
    });
});

describe('een rare pagina laat ons niet hangen', () => {
    const snel = (f: () => unknown) => { const t = performance.now(); f(); expect(performance.now() - t).toBeLessThan(1500); };
    it('kapotte html van drie miljoen tekens', () => {
        for (const stuk of ['<script ', '<meta ', '<a itemprop=', '<script type="application/ld+json">', '<']) snel(() => leesPrijs(stuk.repeat(Math.ceil(3_000_000 / stuk.length))));
    });
    it('robots.txt met heel veel sterretjes', () => {
        snel(() => magLezen(`User-agent: *\nDisallow: /${'*a'.repeat(60)}b\n`, `/${'a'.repeat(400)}`));
        snel(() => magLezen(`User-agent: *\nDisallow: ${' '.repeat(200_000)}x`, '/x'));
    });
    it('leest sterretjes en het einde nog steeds goed', () => {
        const mag = (regel: string, pad: string) => magLezen(`User-agent: *\nDisallow: ${regel}`, pad);
        expect([mag('/*.pdf$', '/a.pdf'), mag('/*.pdf$', '/a.pdf?x'), mag('/a*b*c', '/a1b2c3'), mag('/a*b*c', '/a1c2b3'), mag('/*ab$', '/abab'), mag('*/kar', '/nl/kar')]).toEqual([false, true, false, true, false, false]);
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
const blond = { id: 'p1', naam: 'Proefbrouwer · Blond', winkelprijs_incl_cents: 400, eenheid: 'stuk', prijs_per: 1 };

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
    it('links die al een tijd niet lukken verdringen de goede niet, en komen om de beurt', () => {
        const kapot = Array.from({ length: 60 }, (_, i) => bron({ url: `https://kapot.nl/${i}`, gezien_op: '2026-12-10' })), goed = Array.from({ length: 30 }, (_, i) => bron({ url: `https://goed.nl/${i}`, gezien_op: '2026-12-24' }));
        const dag1 = aanDeBeurt([...kapot, ...goed], '2026-12-31', 40).map((r) => r.url), dag2 = aanDeBeurt(kapot, '2027-01-01', 10).map((r) => r.url);
        expect(dag1.filter((u) => u.includes('goed'))).toHaveLength(30);
        expect(dag1).toHaveLength(40);
        expect(dag1.slice(0, 30).every((u) => u.includes('goed'))).toBe(true);
        expect(dag2).not.toEqual(aanDeBeurt(kapot, '2026-12-31', 10).map((r) => r.url));
    });
    it('vergelijkt een prijs per 100 gram niet met een heel pak', () => {
        expect(webRijen([{ ...blond, eenheid: 'gram', prijs_per: 100 }], [bron({})], '2026-12-31')[0]).toMatchObject({ verschil: null, andereMaat: 'per 100 gram', laag: 350 });
        expect(webRijen([blond], [bron({})], '2026-12-31')[0]).toMatchObject({ verschil: 50, andereMaat: null });
    });
    it('noemt links die bij geen of bij twee producten passen', () => {
        expect(losseLinks([blond], [bron({}), bron({ bier: 'oude naam' }), bron({ bier: 'gestopt', gestopt: true })])).toEqual(['oude naam']);
        expect(losseLinks([blond, { ...blond, id: 'p2' }], [bron({})])).toEqual(['proefbrouwer blond']);
    });
    it('ziet een andere verpakking', () => expect([vreemdVerschil(300, 360), vreemdVerschil(300, 1800), vreemdVerschil(300, 150)]).toEqual([false, true, true]));
    it('de leidraad voor een nieuw bier telt elke winkel één keer', () => {
        const m = (winkel: string, prijs_cents: number, gezien_op: string) => ({ winkel, prijs_cents, gezien_op });
        expect(marktprijs([m('Mister Hop', 350, '2026-12-01'), m('Mister Hop', 375, '2026-12-20')])).toBe(375);
        expect(marktprijs([m('A', 400, '2026-12-20'), m('A', 380, '2026-12-01')])).toBeNull();
    });
});

describe('bewaren en meetellen', () => {
    /* Een database met alleen wat hier nodig is: één rij van vandaag staat er al. */
    const nep = (staat: number | null, updateFout: { code: string; message: string } | null = null) => {
        const gezet: unknown[] = [];
        const sb = { from: () => { let soort = '';
            const q: Record<string, unknown> = {}; for (const k of ['eq', 'select']) q[k] = () => q;
            q.upsert = () => { soort = 'erbij'; return q; };
            q.update = (w: unknown) => { soort = 'wijzig'; if (!updateFout) gezet.push(w); return q; };
            q.maybeSingle = async () => ({ data: staat === null ? null : { id: 'r1', prijs_cents: staat }, error: null });
            q.then = (ok: (x: unknown) => unknown) => Promise.resolve(soort === 'erbij' ? { data: staat === null ? [{ id: 'nieuw' }] : [], error: null } : { data: updateFout ? null : [{ id: 'r1' }], error: updateFout }).then(ok);
            return q; } };
        return { sb: sb as never, gezet };
    };
    const rij = { bier: 'proefbrouwer blond', winkel: 'a.nl', url: 'https://a.nl/x', prijs_cents: 375, inhoud_cl: null, gezien_op: '2026-12-31' };
    it('verbetert een prijs van vandaag, en slikt niets stil in', async () => {
        const anders = nep(350);
        expect(await schrijfPrijs(anders.sb, 'o1', rij)).toBeNull();
        expect(anders.gezet).toEqual([{ prijs_cents: 375 }]);
        const gelijk = nep(375);
        expect(await schrijfPrijs(gelijk.sb, 'o1', rij)).toBeNull();
        expect(gelijk.gezet).toEqual([]);
        expect(await schrijfPrijs(nep(null).sb, 'o1', rij)).toBeNull();
        expect(await schrijfPrijs(nep(350, { code: '42501', message: 'permission denied' }).sb, 'o1', rij)).toBe(AL_VANDAAG);
    });
    it('telt een gestopte link niet mee in het advies voor een nieuw bier, ook zonder die kolom', async () => {
        const rijen = [bron({}), bron({ url: 'https://b.nl/x', winkel: 'b.nl', prijs_cents: 450 }), bron({ url: 'https://c.nl/x', winkel: 'c.nl', prijs_cents: 900, gestopt: true }), bron({ url: 'https://c.nl/x', winkel: 'c.nl', prijs_cents: 900, gezien_op: '2026-12-27' })];
        const sb = (kolom: boolean) => ({ from: () => { let mist = false; const q: Record<string, unknown> = {}; for (const k of ['eq', 'in', 'gte', 'order', 'limit']) q[k] = () => q;
            q.select = (w: string) => { mist = !kolom && w.includes('gestopt'); return q; };
            q.range = () => q; q.then = (ok: (x: unknown) => unknown) => Promise.resolve(mist ? { data: null, error: { code: '42703', message: 'bestaat niet' } } : { data: rijen, error: null }).then(ok); return q; } }) as never;
        expect(await leesMarkt(sb(true), 'o1', ['Proefbrouwer Blond'], new Date('2026-12-31T12:00:00Z'))).toEqual({ 'proefbrouwer blond': 400 });
        expect(Object.keys(await leesMarkt(sb(false), 'o1', ['Proefbrouwer Blond'], new Date('2026-12-31T12:00:00Z')))).toEqual(['proefbrouwer blond']);
    });
});

describe('de vaste ronde', () => {
    it('schrijft alleen wat gelezen is en meldt de rest', async () => {
        const rijen = [bron({}), bron({ url: 'https://b.nl/x', winkel: 'b.nl' }), bron({ url: 'https://c.nl/x', winkel: 'c.nl' }), bron({ url: 'https://d.nl/x', winkel: 'd.nl', gezien_op: '2026-12-30' })].map((r) => ({ ...r, organization_id: 'o1' }));
        const geschreven: Record<string, unknown>[] = [];
        const q: Record<string, unknown> = {};
        for (const k of ['select', 'gte', 'eq', 'order']) q[k] = () => q;
        q.range = async () => ({ data: rijen, error: null });
        q.upsert = (r: Record<string, unknown>) => { geschreven.push(r); return { select: async () => ({ data: [{ id: 'nieuw' }], error: null }) }; };
        const haal: Haal = async (u) => u.pathname === '/robots.txt' ? { status: 404, tekst: '', naar: null } : u.hostname === 'a.nl' ? { status: 200, tekst: prod({ price: 3.75 }), naar: null } : u.hostname === 'b.nl' ? { status: 200, tekst: prod({ price: 21 }), naar: null } : { status: 404, tekst: '', naar: null };
        const r = await prijsRonde({ from: () => q } as never, '2026-12-31', { haal, pauzeMs: 0 });
        expect(r).toMatchObject({ gelezen: 1, veranderd: 1 });
        expect(r.nietGelukt.map((x) => x.winkel).sort()).toEqual(['b.nl', 'c.nl']);
        expect(geschreven).toEqual([{ organization_id: 'o1', bier: 'proefbrouwer blond', winkel: 'a.nl', url: 'https://a.nl/x', prijs_cents: 375, inhoud_cl: 33, gezien_op: '2026-12-31' }]);
    });
});
