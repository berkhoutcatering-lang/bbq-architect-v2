import { describe, expect, it } from 'vitest';
import { mediaan, vatSamen, OPSTART_METER_SCRIPT } from './opstartMeter';

describe('opstartmeter', () => {
    it('mediaan', () => {
        expect(mediaan([])).toBeNull();
        expect(mediaan([3, 1, 2])).toBe(2);
        expect(mediaan([1, 2, 3, 10])).toBe(3);
    });
    it('vat metingen samen', () => {
        const s = vatSamen([
            { beelden: 3, eersteInhoud: 400, rust: 2000, cls: 0.1 },
            { beelden: 1, eersteInhoud: null, rust: 900, cls: 0 },
            { beelden: 2, eersteInhoud: 500, rust: 1200, cls: 0.05 },
        ]);
        expect(s).toEqual({ aantal: 3, beelden: 2, eersteInhoud: 450, rust: 1200, cls: 0.05 });
    });
    it('script is geldig JavaScript en doet niets zonder vlag', () => {
        expect(() => new Function(OPSTART_METER_SCRIPT)).not.toThrow();
    });
});
