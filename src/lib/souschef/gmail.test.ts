import { describe, expect, it } from 'vitest';
import { googleInlogUrl, heeftLeesrecht, leesBericht, magMailen, ontsleutel, versleutel, vindBijlage } from './gmail';

const GEHEIM = 'client-secret-test';

describe('versleutelen van het Google-sleuteltje', () => {
    it('heen en terug geeft hetzelfde', () => {
        const v = versleutel('1//refresh-token', GEHEIM);
        expect(v).not.toContain('refresh-token');
        expect(ontsleutel(v, GEHEIM)).toBe('1//refresh-token');
    });
    it('elke keer anders (eigen startwaarde)', () => {
        expect(versleutel('x', GEHEIM)).not.toBe(versleutel('x', GEHEIM));
    });
    it('met een ander geheim lukt ontsleutelen niet', () => {
        expect(() => ontsleutel(versleutel('x', GEHEIM), 'ander')).toThrow();
    });
});

describe('googleInlogUrl', () => {
    it('vraagt lezen, sorteren en versturen, offline en altijd toestemming', () => {
        const u = new URL(googleInlogUrl({ clientId: 'cid', redirectUri: 'https://app/api/google/terug', staat: 'abc' }));
        expect(u.origin + u.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
        expect(u.searchParams.get('scope')).toBe('openid email https://www.googleapis.com/auth/gmail.modify https://www.googleapis.com/auth/gmail.send');
        expect(u.searchParams.get('access_type')).toBe('offline');
        expect(u.searchParams.get('prompt')).toBe('consent');
        expect(u.searchParams.get('state')).toBe('abc');
        expect(u.searchParams.get('redirect_uri')).toBe('https://app/api/google/terug');
        expect(u.searchParams.get('response_type')).toBe('code');
    });
});

const BERICHT = {
    id: 'm1',
    snippet: 'Beste Mathijs, hierbij de factuur',
    internalDate: '1796112000000',
    payload: {
        headers: [
            { name: 'From', value: 'Veerbeek Uw Slager <info@veerbeek.nl>' },
            { name: 'Subject', value: 'Factuur 2026-112' },
            { name: 'Date', value: 'Tue, 1 Dec 2026 09:12:00 +0100' },
        ],
        parts: [
            { partId: '0', mimeType: 'multipart/alternative', parts: [{ partId: '0.0', mimeType: 'text/plain', body: { size: 40 } }] },
            { partId: '1', mimeType: 'application/pdf', filename: 'factuur-2026-112.pdf', body: { attachmentId: 'ATT-1', size: 120_000 } },
            { partId: '2', mimeType: 'image/png', filename: 'logo.png', body: { attachmentId: 'ATT-2', size: 3_000 } },
            { partId: '3', mimeType: 'application/zip', filename: 'alles.zip', body: { attachmentId: 'ATT-3', size: 9_000 } },
        ],
    },
};

describe('leesBericht', () => {
    it('afzender, onderwerp, datum en alleen bruikbare bijlagen', () => {
        expect(leesBericht(BERICHT)).toEqual({
            id: 'm1',
            van: 'Veerbeek Uw Slager <info@veerbeek.nl>',
            onderwerp: 'Factuur 2026-112',
            datum: '2026-12-01',
            stukje: 'Beste Mathijs, hierbij de factuur',
            bijlagen: [
                { id: '1', naam: 'factuur-2026-112.pdf', soort: 'application/pdf', kb: 117 },
                { id: '2', naam: 'logo.png', soort: 'image/png', kb: 3 },
            ],
        });
    });
    it('zonder kopregels: lege velden, geen verzonnen waarden', () => {
        expect(leesBericht({ id: 'm2', payload: {} })).toEqual({ id: 'm2', van: '', onderwerp: '', datum: null, stukje: '', bijlagen: [] });
    });
});

describe('vindBijlage', () => {
    it('zoekt op onderdeel-nummer, niet op de wisselende bijlage-sleutel', () => {
        expect(vindBijlage(BERICHT, '1')).toEqual({ naam: 'factuur-2026-112.pdf', soort: 'application/pdf', sleutel: 'ATT-1' });
    });
    it('onbekend onderdeel of een zip: niets', () => {
        expect(vindBijlage(BERICHT, '9')).toBeNull();
        expect(vindBijlage(BERICHT, '3')).toBeNull();
    });
});

describe('wat een koppeling mag', () => {
    const LEZEN = 'openid email https://www.googleapis.com/auth/gmail.readonly';
    const MAILEN = 'openid email https://www.googleapis.com/auth/gmail.modify https://www.googleapis.com/auth/gmail.send';
    it('oude koppeling mag lezen maar niet mailen', () => {
        expect(heeftLeesrecht(LEZEN)).toBe(true);
        expect(magMailen(LEZEN)).toBe(false);
    });
    it('nieuwe koppeling mag alles', () => {
        expect(heeftLeesrecht(MAILEN)).toBe(true);
        expect(magMailen(MAILEN)).toBe(true);
    });
    it('zonder Gmail mag niets', () => {
        expect(heeftLeesrecht('openid email')).toBe(false);
        expect(magMailen('openid email')).toBe(false);
    });
    it('inlog-url vraagt modify en send', () => {
        const u = new URL(googleInlogUrl({ clientId: 'c', redirectUri: 'r', staat: 's' }));
        expect(u.searchParams.get('scope')).toContain('gmail.modify');
        expect(u.searchParams.get('scope')).toContain('gmail.send');
    });
});
