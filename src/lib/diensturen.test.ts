import { describe, expect, it } from 'vitest';
import { dienstUren, vergetenKlokken } from './diensturen';

const nu = new Date('2026-12-26T12:00:00Z');
const dienst = (id: number, start: string, eind: string | null, status = 'completed') => ({ id, start_time: start, end_time: eind, status });

describe('dienstUren', () => {
    it('rekent een gewone dienst in uren', () => expect(dienstUren(dienst(1, '2026-12-01T08:00:00Z', '2026-12-01T16:30:00Z'))).toBe(8.5));
    it('telt een dienst van meer dan een etmaal niet mee: dat is een vergeten klok', () => {
        expect(dienstUren(dienst(1, '2026-12-01T08:00:00Z', '2026-12-02T08:00:00Z'))).toBe(24);
        expect(dienstUren(dienst(1, '2026-12-01T08:00:00Z', '2026-12-31T18:00:00Z'))).toBe(0);
    });
    it('is nul zonder eindtijd, bij een kapotte tijd of als het eind voor het begin ligt', () => {
        expect(dienstUren(dienst(1, '2026-12-01T08:00:00Z', null))).toBe(0);
        expect(dienstUren(dienst(1, 'x', 'y'))).toBe(0);
        expect(dienstUren(dienst(1, '2026-12-01T08:00:00Z', '2026-12-01T07:00:00Z'))).toBe(0);
    });
});

describe('vergetenKlokken', () => {
    it('vindt een te lange dienst en een klok die al langer dan een etmaal loopt', () => {
        const logs = [
            dienst(1, '2026-12-01T08:00:00Z', '2026-12-01T16:00:00Z'),
            dienst(2, '2026-11-01T08:00:00Z', '2026-11-20T08:00:00Z'),
            dienst(3, '2026-12-20T08:00:00Z', null, 'active'),
            dienst(4, '2026-12-26T08:00:00Z', null, 'active'),
        ];
        expect(vergetenKlokken(logs, nu).map((l) => l.id)).toEqual([2, 3]);
    });
});
