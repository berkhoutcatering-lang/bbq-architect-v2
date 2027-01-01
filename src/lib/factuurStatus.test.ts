import { describe, expect, it } from 'vitest';
import { FACTUUR_KEUZES, aantalTeLaat } from './factuurStatus';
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

describe('het rode getal bij Facturen', () => {
    const f = (status: string, vervaldatum: string | null = '2026-12-26') => ({ status, vervaldatum });
    it('telt geen concept, want dat heeft de klant nooit gekregen', () => {
        expect(aantalTeLaat([f('concept'), f('concept', '2026-01-01')], '2026-12-31')).toBe(0);
    });
    it('telt wel wat verstuurd is en over de datum', () => {
        expect(aantalTeLaat([f('verzonden'), f('vervallen'), f('betaald'), f('geannuleerd'), f('verzonden', '2026-12-31'), f('verzonden', null)], '2026-12-31')).toBe(2);
    });
});
