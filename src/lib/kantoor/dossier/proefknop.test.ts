import { describe, expect, it } from 'vitest';
import { beoordeel, magProefknop, PROEF_BRANCH, PROEF_MODEL } from './proefknop';
import { F_TEST_001_AI } from './proef';

const S = 'x'.repeat(32);
const preview = { VERCEL_ENV: 'preview', VERCEL_GIT_COMMIT_REF: PROEF_BRANCH, KANTOOR_PROEF_SLEUTEL: S, ANTHROPIC_API_KEY: 'k' };

describe('Proefknop LEES-05', () => {
    it('werkt in de testversie van deze branch met de juiste sleutel', () => {
        expect(magProefknop(preview, S)).toBe(true);
    });
    it('werkt NIET in productie, ook niet met de juiste sleutel', () => {
        expect(magProefknop({ ...preview, VERCEL_ENV: 'production' }, S)).toBe(false);
        expect(magProefknop({ ...preview, VERCEL_ENV: 'production', VERCEL_GIT_COMMIT_REF: 'main' }, S)).toBe(false);
    });
    it('werkt niet op een andere branch, zonder sleutel, met een korte sleutel of zonder AI-sleutel', () => {
        expect(magProefknop({ ...preview, VERCEL_GIT_COMMIT_REF: 'main' }, S)).toBe(false);
        expect(magProefknop(preview, null)).toBe(false);
        expect(magProefknop({ ...preview, KANTOOR_PROEF_SLEUTEL: 'kort' }, 'kort')).toBe(false);
        expect(magProefknop({ ...preview, ANTHROPIC_API_KEY: undefined }, S)).toBe(false);
        expect(magProefknop({}, S)).toBe(false);
    });
    it('gebruikt alleen het goedkoopste model', () => {
        expect(PROEF_MODEL).toBe('claude-haiku-4-5');
    });
    it('een goed antwoord wordt gekeurd en de som sluit', () => {
        const u = beoordeel('```json\n' + JSON.stringify(F_TEST_001_AI) + '\n```');
        expect(u.gelukt).toBe(true);
        if (u.gelukt) { expect(u.lezing.regels[0].aantal).toBe(2); expect(u.natelling.sluit).toBe(true); }
    });
    it('geen JSON = niet gelukt, niets gegokt', () => {
        expect(beoordeel('Sorry, ik kan dit niet lezen.')).toEqual({ gelukt: false, reden: 'geen geldige JSON' });
    });
});
