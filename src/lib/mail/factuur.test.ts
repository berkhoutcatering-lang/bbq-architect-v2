import { describe, expect, it } from 'vitest';
import type { Uitlezing } from '@/lib/souschef/bon';
import { factuurVelden } from './factuur';

const u = (p: Partial<Uitlezing['bon_preview']>): Uitlezing => ({
    bon_preview: { leverancier_naam: 'Sligro', leverancier_id: 4, datum: '2026-12-01', totaal_bedrag: 123.45, netto_bedrag: 113.26, btw_laag_bedrag: 10.19, btw_hoog_bedrag: 0, ...p },
    items_with_suggestions: [], image_hash: 'h', mime_type: 'application/pdf', source_type: 'pdf',
});

describe('factuurVelden', () => {
    it('leest bedrag in centen en de datum', () => {
        expect(factuurVelden(u({}))).toEqual({ bedragCents: 12345, datum: '2026-12-01' });
    });
    it('rondt af op hele centen', () => {
        expect(factuurVelden(u({ totaal_bedrag: 19.999 })).bedragCents).toBe(2000);
    });
    it('geen bedrag gelezen = leeg, nooit een schatting', () => {
        expect(factuurVelden(u({ totaal_bedrag: 0 })).bedragCents).toBeNull();
        expect(factuurVelden(u({ totaal_bedrag: Number.NaN })).bedragCents).toBeNull();
        expect(factuurVelden(u({ totaal_bedrag: -5 })).bedragCents).toBeNull();
    });
    it('onmogelijke of ontbrekende datum = leeg', () => {
        expect(factuurVelden(u({ datum: '2026-13-01' })).datum).toBeNull();
        expect(factuurVelden(u({ datum: '1 december' })).datum).toBeNull();
        expect(factuurVelden(u({ datum: null })).datum).toBeNull();
    });
});
