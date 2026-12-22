import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { foutRij, isTestbrowser, MAX_BERICHT, MAX_STACK, schoneTekst, schoonPad } from './meten';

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
        expect(readFileSync(f, 'utf8')).toContain('meldFout(error);');
    });
});
