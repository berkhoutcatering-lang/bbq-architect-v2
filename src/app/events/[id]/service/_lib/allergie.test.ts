import { describe, expect, it } from 'vitest';
import { berekenNu } from '../_components/v2/helpers';
import { allergieOpErnst, allergieWaar, allergieWat } from './allergie';
import type { AllergyEntry } from '../_types/service';

const gast = (o: Partial<AllergyEntry>): AllergyEntry => ({ table: 1, seat: 0, name: 'Proefgast', allergens: ['G'], note: '', severity: 'normal', ...o });

describe('allergieën op het servicescherm', () => {
    it('een notitie verdringt het allergeen niet', () => {
        expect(allergieWat(gast({ note: 'ook geen sporen' }))).toBe('Gluten, ook geen sporen');
        expect(allergieWat(gast({ note: 'gluten' }))).toBe('Gluten');
    });
    it('zegt eerlijk dat de tafel of de allergie niet is ingevuld', () => {
        expect(allergieWaar(gast({ table: 0 }))).toBe('Tafel onbekend');
        expect(allergieWat(gast({ allergens: [] }))).toBe('allergie, niet ingevuld welke');
    });
    it('laat niemand weg en zet de ernstigste bovenaan', () => {
        const lijst = [gast({ table: 1 }), gast({ table: 9, severity: 'critical' }), gast({ table: 0 }), gast({ table: 5, severity: 'high' })];
        expect(allergieOpErnst(lijst).map((a) => a.table)).toEqual([9, 5, 0, 1]);
    });
    it('een strenge allergie zonder tafel is geen "geen strenge allergieën"', () => {
        const nu = berekenNu({ mise: [], steps: [] } as never, { mise: {}, stappen: {} } as never, [gast({ table: 0, severity: 'critical' })]);
        expect(nu.strengeAllergieen).toEqual(['Tafel onbekend: gluten']);
    });
});
