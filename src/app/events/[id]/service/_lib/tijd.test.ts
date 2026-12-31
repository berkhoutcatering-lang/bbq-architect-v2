import { describe, expect, it } from 'vitest';
import { tijdRegels } from '@/app/api/chef-coach/tijdRegels';
import { aftellen, gangKlok, isKlusdag, minutenTotGang, schemaStand } from './tijd';

const klus = { dag: '2026-12-31', startTime: '17:00', startBekend: true };
const gang = { serveTime: 30, status: 'queued' as const };
const nl = (dag: string, klok: string) => new Date(`${dag}T${klok}:00+01:00`);

describe('tijd op het servicescherm', () => {
    it('telt af op de dag zelf', () => {
        expect(minutenTotGang(klus, gang, nl('2026-12-31', '16:50'))).toBe(40);
        expect(schemaStand(klus, gang, nl('2026-12-31', '16:50'))).toEqual({ toon: 'ok', tekst: 'Op schema' });
        expect(schemaStand(klus, gang, nl('2026-12-31', '17:35')).tekst).toBe('Op schema');
        expect(schemaStand(klus, gang, nl('2026-12-31', '17:42'))).toEqual({ toon: 'warn', tekst: '+12 min achter' });
        expect(schemaStand(klus, { ...gang, status: 'served' }, nl('2026-12-31', '19:00')).tekst).toBe('Op schema');
    });
    it('zegt op een andere dag welke dag het is, en rekent niets uit', () => {
        expect(schemaStand(klus, gang, nl('2026-12-30', '13:52'))).toEqual({ toon: 'info', tekst: 'Morgen' });
        expect(schemaStand(klus, gang, nl('2026-12-24', '20:00')).tekst).toBe('Over 7 dagen');
        expect(schemaStand({ ...klus, dag: '2026-09-18' }, gang, nl('2026-12-31', '13:52')).tekst).toMatch(/^Was 18 sep/);
        expect(schemaStand(klus, gang, nl('2027-01-04', '09:00')).tekst).toContain('2026');
        expect(minutenTotGang(klus, gang, nl('2026-12-30', '13:52'))).toBeNull();
    });
    it('loopt na middernacht door bij de klus van gisteren', () => {
        expect(isKlusdag(klus, nl('2027-01-01', '00:30'))).toBe(true);
        expect(minutenTotGang({ ...klus, startTime: '23:30' }, { serveTime: 60 }, nl('2027-01-01', '00:10'))).toBe(20);
        expect(gangKlok({ ...klus, startTime: '23:30' }, { serveTime: 60 })).toBe('00:30');
        expect(isKlusdag(klus, nl('2027-01-01', '06:00'))).toBe(false);
    });
    it('verzint geen starttijd', () => {
        const zonder = { ...klus, startBekend: false };
        expect(gangKlok(zonder, gang)).toBeNull();
        expect(minutenTotGang(zonder, gang, nl('2026-12-31', '16:50'))).toBeNull();
        expect(schemaStand(zonder, gang, nl('2026-12-31', '16:50'))).toEqual({ toon: 'warn', tekst: 'Geen starttijd' });
        expect(schemaStand({ ...klus, dag: undefined }, gang, nl('2026-12-31', '16:50')).tekst).toBe('Geen datum');
    });
    it('schrijft lange tijden in uren', () => {
        expect([0, -5, 25, 60, 217].map(aftellen)).toEqual(['nu', 'nu', 'over 25 min', 'over 1 u', 'over 3 u 37 min']);
    });
    it('Rook hoort het als de klus niet vandaag is of geen starttijd heeft', () => {
        expect(tijdRegels({ klusVandaag: false, startBekend: true }).join()).toContain('NIET vandaag');
        expect(tijdRegels({ klusVandaag: true, startBekend: false }).join()).toContain('GEEN STARTTIJD');
        expect(tijdRegels({ klusVandaag: true, startBekend: true })).toEqual([]);
        expect(tijdRegels({})).toEqual([]);
    });
});
