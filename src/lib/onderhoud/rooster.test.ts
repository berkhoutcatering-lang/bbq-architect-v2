import { describe, expect, it } from 'vitest';
import { leesRooster, runsTussen, vorigeRun } from './rooster';

const d = (iso: string) => new Date(iso);

describe('rooster', () => {
    it('dagelijks om 04:30', () => {
        expect(vorigeRun('30 4 * * *', d('2026-12-20T10:00:00Z'))?.toISOString()).toBe('2026-12-20T04:30:00.000Z');
        expect(vorigeRun('30 4 * * *', d('2026-12-20T04:00:00Z'))?.toISOString()).toBe('2026-12-19T04:30:00.000Z');
    });
    it('elke 5 minuten', () => {
        expect(vorigeRun('*/5 * * * *', d('2026-12-20T10:07:30Z'))?.toISOString()).toBe('2026-12-20T10:05:00.000Z');
    });
    it('maandelijks op de 1e', () => {
        expect(vorigeRun('0 5 1 * *', d('2026-12-20T10:00:00Z'))?.toISOString()).toBe('2026-12-01T05:00:00.000Z');
    });
    it('lijsten, reeksen en weekdagen', () => {
        const r = leesRooster('0,30 8-9 * * 1-5');
        expect([...r.minuut]).toEqual([0, 30]);
        expect([...r.uur]).toEqual([8, 9]);
        /* 20 dec 2026 is een zondag: terug naar vrijdag 18 dec 09:30. */
        expect(vorigeRun(r, d('2026-12-20T12:00:00Z'))?.toISOString()).toBe('2026-12-18T09:30:00.000Z');
    });
    it('runs tussen twee momenten', () => {
        const r = runsTussen('30 4 * * *', d('2026-12-17T05:00:00Z'), d('2026-12-20T06:00:00Z'));
        expect(r.map((x) => x.toISOString().slice(0, 10))).toEqual(['2026-12-20', '2026-12-19', '2026-12-18']);
    });
    it('foute regel', () => {
        expect(() => leesRooster('* * *')).toThrow();
        expect(() => leesRooster('61 * * * *')).toThrow();
    });
});
