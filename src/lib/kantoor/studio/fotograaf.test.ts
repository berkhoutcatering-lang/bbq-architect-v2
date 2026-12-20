import { describe, expect, it } from 'vitest';
import { BLIKKEN, doelDeel, welkBlik } from './fotograaf';

describe('blikmaten', () => {
    it('kiest het juiste blik uit inhoud en verhouding', () => {
        expect(welkBlik(33, 1.75)).toBe(BLIKKEN['standaard-33']);
        expect(welkBlik(33, 2.5)).toBe(BLIKKEN['sleek-33']);
        expect(welkBlik(44, 2.3)).toBe(BLIKKEN['standaard-44']);
        expect(welkBlik(50, null)).toBe(BLIKKEN['standaard-50']);
    });
    it('Mangofeber (sleek) is hoger dan Easy Cocaine (33) en lager dan Oseka (44)', () => {
        const sleek = doelDeel(BLIKKEN['sleek-33']), laag = doelDeel(BLIKKEN['standaard-33']), hoog = doelDeel(BLIKKEN['standaard-44']);
        expect(sleek).toBeGreaterThan(laag);
        expect(sleek).toBeLessThan(hoog);
    });
});
