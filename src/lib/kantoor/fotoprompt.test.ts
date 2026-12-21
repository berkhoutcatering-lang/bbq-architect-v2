import { describe, expect, it } from 'vitest';
import { fotoPrompt } from './fotoprompt';

describe('fotoPrompt', () => {
    it('vult blik in uit de factuur', () => {
        const p = fotoPrompt({ biernaam: 'In The Steep', brouwerij: 'Outer Range', verpakking: 'blik', inhoudCl: 44 });
        expect(p).toContain('a 44cl can of In The Steep by Outer Range');
        expect(p).toContain('brushed aluminium');
        expect(p).not.toContain('[');
    });
    it('maakt een fles van een fles, zonder inhoud als die onbekend is', () => {
        const p = fotoPrompt({ biernaam: 'Zwoel Blondje', brouwerij: 'De Meteoor', verpakking: 'fles', inhoudCl: null });
        expect(p).toContain('a bottle of Zwoel Blondje by De Meteoor');
        expect(p).toContain('beer colour visible through the glass');
        expect(p).not.toContain('aluminium');
    });
});
