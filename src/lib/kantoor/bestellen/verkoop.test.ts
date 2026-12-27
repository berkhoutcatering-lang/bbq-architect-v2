import { describe, expect, it } from 'vitest';
import { eersteDagen } from './verkoop';

const r = (hoeveelheid: number, resultaat: number, dag: string, winkel_product_id = 'a') => ({ winkel_product_id, hoeveelheid, resultaat, created_at: `2027-02-${dag}T10:00:00Z` });

describe('sinds wanneer is de verkoop van een product bijgehouden', () => {
    it('een levering die het kantoor boekt begint met een telling van 0: de dag van de ontvangst telt', () => {
        expect([...eersteDagen([r(0, 0, '10'), r(24, 24, '10'), r(-22, 2, '10')])]).toEqual([['a', '2027-02-10']]);
        expect([...eersteDagen([r(0, 0, '03'), r(24, 24, '10')])]).toEqual([['a', '2027-02-10']]);
    });
    it('begonnen met een echte telling', () => {
        expect([...eersteDagen([r(9, 9, '05'), r(-3, 6, '06')])]).toEqual([['a', '2027-02-05']]);
    });
    it('lag er al iets, dan is het er al langer', () => {
        expect(eersteDagen([r(-3, 6, '05'), r(24, 30, '06')]).size).toBe(0);
        /* Nageteld en het klopte, of op nul geteld terwijl er iets stond. */
        expect(eersteDagen([r(0, 6, '05')]).size).toBe(0);
        expect(eersteDagen([r(-6, 0, '05'), r(24, 24, '06')]).size).toBe(0);
    });
    it('alleen een lege plank: nog geen begin; en elk product apart', () => {
        expect(eersteDagen([r(0, 0, '05')]).size).toBe(0);
        expect([...eersteDagen([r(0, 0, '05'), r(5, 5, '06', 'b'), r(8, 8, '07')])]).toEqual([['b', '2027-02-06'], ['a', '2027-02-07']]);
    });
});
