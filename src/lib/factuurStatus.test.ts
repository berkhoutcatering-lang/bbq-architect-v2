import { describe, expect, it } from 'vitest';
import { FACTUUR_KEUZES } from './factuurStatus';
import { FACTUUR_STATUSES } from './schemas/factuur';
import { teltAlsOmzet } from './jaaromzet';

describe('FACTUUR_KEUZES', () => {
    it('een factuur die er niet had moeten zijn, kun je zelf uit de omzet halen', () => {
        expect(FACTUUR_KEUZES).toContain('geannuleerd');
        expect(teltAlsOmzet({ status: 'geannuleerd' })).toBe(false);
    });
    it('biedt alleen statussen aan die de server aanneemt', () => {
        for (const s of FACTUUR_KEUZES) expect(FACTUUR_STATUSES).toContain(s);
    });
});
