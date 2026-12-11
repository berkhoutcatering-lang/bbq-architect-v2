import { describe, expect, it } from 'vitest';
import { leesOrgCache, onboardingAlKlaar, orgCacheTekst } from './opstartCache';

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
