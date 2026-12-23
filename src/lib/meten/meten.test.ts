import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { foutRij, isTest, isTestbrowser, MAX_BERICHT, MAX_STACK, schoneTekst, schoonPad } from './meten';

describe('schoonPad', () => {
    it.each([
        ['/events', '/events'],
        ['/', '/'],
        ['', '/'],
        ['/klanten?zoek=Jan%20Jansen', '/klanten'],
        ['/events/12/hub', '/events/ID/hub'],
        ['/gerechten/0b6e2c1a-1111-4222-8333-444455556666', '/gerechten/ID'],
        ['/q/aB3dE5fG7hI9jK1lM3', '/q/ID'],
        ['/verkoop/toonbank/te-controleren', '/verkoop/toonbank/te-controleren'],
        ['/facturen#onder', '/facturen'],
    ])('%s wordt %s', (in_, uit) => expect(schoonPad(in_)).toBe(uit));
});

describe('schoneTekst', () => {
    it('haalt mailadres, id, telefoonnummer en zoektekst weg', () => {
        const t = schoneTekst('Fout bij jan@voorbeeld.nl (0b6e2c1a-1111-4222-8333-444455556666) tel 06 12 34 56 78 op https://x.nl/rest?naam=eq.Jan', 500);
        expect(t).toBe('Fout bij (mailadres) (ID) tel (nummer) op https://x.nl/rest');
    });
    it('laat regelnummers in de code staan', () => {
        expect(schoneTekst('at f (https://x.nl/_next/a.js:12:34567)', 500)).toBe('at f (https://x.nl/_next/a.js:12:34567)');
        expect(schoneTekst('at f (https://x.nl/_next/a.js?dpl=abc:12:34567)', 500)).toBe('at f (https://x.nl/_next/a.js:12:34567)');
    });
});

describe('schoneTekst: wat de keurder vond', () => {
    it.each([
        ['at https://x.nl/q/aB3dE5fG7hI9jK1lM3nO:12:3', 'at https://x.nl/q/ID:12:3'],
        ['Zie /share/' + 'a1b2'.repeat(16) + '.', 'Zie /share/ID.'],
        ['GET /api/klanten?zoek=Jan%20Jansen mislukt', 'GET /api/klanten mislukt'],
        ['https://x.nl/rest?t=gte.2026-01-01T10:00:00&naam=eq.Jan', 'https://x.nl/rest'],
        ['bel 06-12345678 of 0591-123456', 'bel (nummer) of (nummer)'],
        ['Unexpected token J, "Jan Jansen" is not valid JSON', 'Unexpected token J, "(tekst)" is not valid JSON'],
        ['render@https://x.nl/_next/static/chunks/0a1b2c3d4e5f.js:1:2345', 'render@https://x.nl/_next/static/chunks/0a1b2c3d4e5f.js:1:2345'],
        ['tel:0612345678 of 06.12345678 of +31 6 12345678', 'tel:(nummer) of (nummer) of (nummer)'],
        ['Invalid time value 2026-12-22', 'Invalid time value 2026-12-22'],
        ['Could not find the "kleur" column of "events"', 'Could not find the "kleur" column of "events"'],
        ['violates unique constraint "klanten_email_key"', 'violates unique constraint "klanten_email_key"'],
        ['gezocht op "jansen"', 'gezocht op "(tekst)"'],
        ["Cannot read properties of undefined (reading 'naam')", "Cannot read properties of undefined (reading 'naam')"],
        ['at f (https://x.nl/_next/static/chunks/0a1b2c3d4e5f6a7b8c.js:1:22)', 'at f (https://x.nl/_next/static/chunks/0a1b2c3d4e5f6a7b8c.js:1:22)'],
    ])('%s', (in_, uit) => expect(schoneTekst(in_, 500)).toBe(uit));
    it('blijft snel op heel lange tekst', () => {
        const t = performance.now();
        schoneTekst('a'.repeat(400_000), MAX_STACK);
        expect(performance.now() - t).toBeLessThan(1000);
    });
});

describe('isTest', () => {
    it('alleen buiten de echte app of op eigen melding', () => {
        expect(isTest(false, { VERCEL_ENV: 'production', NODE_ENV: 'production' })).toBe(false);
        expect(isTest(true, { VERCEL_ENV: 'production', NODE_ENV: 'production' })).toBe(true);
        expect(isTest(false, { VERCEL_ENV: 'preview', NODE_ENV: 'production' })).toBe(true);
        expect(isTest(false, { NODE_ENV: 'development' })).toBe(true);
        /* Geeft Vercel de naam niet door, dan raken echte bezoeken niet stil kwijt als test. */
        expect(isTest(undefined, { NODE_ENV: 'production' })).toBe(false);
    });
});

describe('isTestbrowser', () => {
    it('herkent het browserpaneel van Claude en testprogramma’s, niet een gewone browser', () => {
        expect(isTestbrowser('Mozilla/5.0 () AppleWebKit/537.36 () Claude/19.39161.7 Chrome/156.0 Safari/537.36', false)).toBe(true);
        expect(isTestbrowser('Mozilla/5.0 HeadlessChrome/156.0', false)).toBe(true);
        expect(isTestbrowser('Mozilla/5.0 Chrome/156.0 Safari/537.36', true)).toBe(true);
        expect(isTestbrowser('Mozilla/5.0 (iPhone) Version/19.0 Mobile Safari/604.1', false)).toBe(false);
    });
});

describe('foutRij', () => {
    it('vult precies de kolommen die error_logs live heeft (nagekeken 22-12-2026)', () => {
        const r = foutRij({ message: 'Kapot', stack: 'at x', page: '/events/12?a=1', organizationId: 'x' }, 'UA', false);
        expect(r).toEqual({ message: 'Kapot', stack: 'at x', url: '/events/ID', user_agent: 'UA' });
    });
    it('een test is te herkennen, ook zonder scherm', () => {
        expect(foutRij({ message: 'x', page: '/events' }, null, true)?.url).toBe('/events?test=1');
        expect(foutRij({ message: 'x' }, null, true)?.url).toBe('?test=1');
        expect(foutRij({ message: 'x' }, null, false)?.url).toBeNull();
    });
    it('houdt het foutnummer van Next heel', () => {
        expect(foutRij({ message: 'Render mislukt', digest: '2338475629' }, null, false)?.message).toBe('Render mislukt [2338475629]');
        expect(foutRij({ message: 'x', digest: 'jan jansen' }, null, false)?.message).toBe('x');
    });
    it('zonder melding geen regel', () => {
        for (const b of [null, undefined, 'x', {}, { message: '  ' }, { message: 4 }, { errorMessage: 'oud' }]) expect(foutRij(b, null, false)).toBeNull();
    });
    it('kapt lange teksten af', () => {
        const r = foutRij({ message: 'a'.repeat(9000), stack: 'b'.repeat(9000) }, 'c'.repeat(9000), false)!;
        expect([r.message.length, r.stack!.length, r.user_agent!.length]).toEqual([MAX_BERICHT, MAX_STACK, 300]);
    });
});

describe('elk foutscherm meldt zijn fout', () => {
    const schermen = execSync('find src/app -name error.tsx -o -name global-error.tsx', { encoding: 'utf8' }).trim().split('\n');
    it('er zijn foutschermen', () => expect(schermen.length).toBeGreaterThan(20));
    it.each([...schermen, 'src/components/ErrorBoundaryLogger.tsx'])('%s', (f) => {
        expect(readFileSync(f, 'utf8')).toMatch(/^\s*meldFout\(error\);/m);
    });
});

describe('de meting hangt vast in de app', () => {
    const bron = (f: string) => readFileSync(f, 'utf8');
    it('de zoekbalk stuurt het soort, nooit de titel', () => {
        expect(bron('src/components/CommandPalette.tsx')).toMatch(/^\s*telZoekroute\(window\.location\.pathname, result\.href, result\.type\);/m);
    });
    it('beide bezoekmeldingen dragen het testmerkje', () => {
        const b = bron('src/lib/useActivityTracker.ts');
        expect(b.match(/^\s*const test = isTestbezoek\(\);/gm)).toHaveLength(2);
        expect(b.match(/^\s*test,$/gm)).toHaveLength(2);
    });
    it('de beheercijfers tellen testfouten en zoekbalkregels niet mee', () => {
        expect(bron('src/app/api/admin/retention/route.ts')).toMatch(/filter\(\(r\) => !r\.url\?\.endsWith\('\?test=1'\)\)/);
        expect(bron('src/app/api/admin/analytics/route.ts')).toMatch(/^\s*\.neq\('action', 'zoekbalk'\)/m);
    });
});
