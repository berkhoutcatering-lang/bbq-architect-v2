import { describe, expect, it } from 'vitest';
import { oordeelElings, oordeelGemini, oordeelGmail } from './koppelingen';

describe('koppelingwachter', () => {
    it('Gmail', () => {
        expect(oordeelGmail({ ok: true, email: 'x' }).kleur).toBe('groen');
        expect(oordeelGmail({ ok: false, reden: 'verlopen' })).toMatchObject({ kleur: 'rood' });
        expect(oordeelGmail({ ok: false, reden: 'verlopen' }).zin).toMatch(/opnieuw/);
        expect(oordeelGmail({ fout: 'timeout' }).kleur).toBe('oranje');
    });
    it('Gemini', () => {
        expect(oordeelGemini(200).kleur).toBe('groen');
        expect(oordeelGemini(403).kleur).toBe('rood');
        expect(oordeelGemini(429).kleur).toBe('oranje');
        expect(oordeelGemini(null).kleur).toBe('oranje');
    });
    it('Elings', () => {
        expect(oordeelElings(200, true).kleur).toBe('groen');
        expect(oordeelElings(200, false).kleur).toBe('rood');
        expect(oordeelElings(503, false).kleur).toBe('rood');
        expect(oordeelElings(null, false).kleur).toBe('oranje');
    });
});
