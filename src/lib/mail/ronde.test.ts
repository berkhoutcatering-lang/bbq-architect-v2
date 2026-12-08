import { describe, expect, it } from 'vitest';
import { naCron } from './ronde';

describe('naCron', () => {
    it('telt gelukt en mislukt', () => {
        expect(naCron([{ ok: true }, { ok: false, fout: 'verlopen' }, { ok: true }])).toEqual({ gebruikers: 3, gelukt: 2, mislukt: 1 });
        expect(naCron([])).toEqual({ gebruikers: 0, gelukt: 0, mislukt: 0 });
    });
});
