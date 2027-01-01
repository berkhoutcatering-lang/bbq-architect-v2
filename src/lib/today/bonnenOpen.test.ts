import { describe, expect, it } from 'vitest';
import { bonOpen, telBonnenOpen, type BonStand } from './bonnenOpen';

const bon = (o: Partial<BonStand> = {}): BonStand => ({ id: 1, datum: '2027-01-05', rgs_code: 'WKprInh', ai_classify_status: 'manual', voorbelasting_bevestigd: true, ...o });

describe('bonnen die nog nagekeken moeten worden', () => {
    it('een bevestigde bon met datum en kostensoort is klaar', () => expect(bonOpen(bon())).toBe(false));
    it('open zolang hij niet bevestigd is of iets mist', () => {
        const open = [bon({ voorbelasting_bevestigd: null }), bon({ datum: null }), bon({ rgs_code: null }), bon({ ai_classify_status: 'twijfel' })];
        expect(open.every(bonOpen)).toBe(true);
        expect(telBonnenOpen([bon(), ...open])).toBe(4);
    });
});
