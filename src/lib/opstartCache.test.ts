import { describe, expect, it } from 'vitest';
import { leesOrgCache, leesOrgCookie, onboardingAlKlaar, orgCacheTekst, orgCookieTekst } from './opstartCache';

describe('leesOrgCache', () => {
    const tekst = orgCacheTekst({ userId: 'u1', orgId: 'o1', role: 'Admin', organization: { id: 'o1', name: 'Proef' } });

    it('geeft de bewaarde organisatie terug voor dezelfde gebruiker', () => {
        expect(leesOrgCache(tekst, 'u1')).toEqual({ userId: 'u1', orgId: 'o1', role: 'Admin', organization: { id: 'o1', name: 'Proef' } });
    });

    it('geeft niets voor een andere gebruiker op hetzelfde toestel', () => {
        expect(leesOrgCache(tekst, 'u2')).toBeNull();
    });

    it('geeft niets bij lege of kapotte opslag', () => {
        expect(leesOrgCache(null, 'u1')).toBeNull();
        expect(leesOrgCache('{kapot', 'u1')).toBeNull();
        expect(leesOrgCache(JSON.stringify({ userId: 'u1' }), 'u1')).toBeNull();
        expect(leesOrgCache(JSON.stringify({ userId: 'u1', orgId: 'o1', role: 'Baas' }), 'u1')).toBeNull();
    });
});

describe('onboardingAlKlaar', () => {
    it('slaat de controle alleen over voor de gebruiker van wie het vinkje is', () => {
        expect(onboardingAlKlaar('u1', 'u1')).toBe(true);
        expect(onboardingAlKlaar('u2', 'u1')).toBe(false);
        expect(onboardingAlKlaar(undefined, 'u1')).toBe(false);
        expect(onboardingAlKlaar('', '')).toBe(false);
    });
});

describe('org-cookie', () => {
    const u = '11111111-1111-1111-1111-111111111111';
    const o = '3f6f7bfd-4f0d-407e-b505-7c6ab0c2c879';
    it('heen en terug', () => {
        expect(leesOrgCookie(orgCookieTekst({ userId: u, orgId: o, role: 'Admin' }), u)).toEqual({ orgId: o, role: 'Admin' });
    });
    it('andere gebruiker of rommel = niets', () => {
        expect(leesOrgCookie(orgCookieTekst({ userId: u, orgId: o, role: 'Admin' }), 'iemand-anders')).toBeNull();
        expect(leesOrgCookie(`${u}.niet-een-id.Admin`, u)).toBeNull();
        expect(leesOrgCookie(`${u}.${o}.Baas`, u)).toBeNull();
        expect(leesOrgCookie(undefined, u)).toBeNull();
    });
});
