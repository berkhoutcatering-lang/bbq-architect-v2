import { describe, expect, it } from 'vitest';
import { dagVanBon, openKassadag, openKassadagZin, verkoopdag } from './verkoopdag';

describe('de echte verkoopdag', () => {
    it('volgt de klok in Nederland, winter en zomer', () => {
        expect(verkoopdag(new Date('2027-01-05T23:30:00Z'))).toBe('2027-01-05'); /* 00:30 's nachts */
        expect(verkoopdag(new Date('2027-01-06T03:59:00Z'))).toBe('2027-01-05');
        expect(verkoopdag(new Date('2027-01-06T04:00:00Z'))).toBe('2027-01-06'); /* 05:00 */
        expect(verkoopdag(new Date('2027-07-06T02:59:00Z'))).toBe('2027-07-05');
        expect(verkoopdag(new Date('2027-07-06T03:00:00Z'))).toBe('2027-07-06');
        expect(verkoopdag(new Date('2027-01-01T01:00:00Z'))).toBe('2026-12-31');
    });
    it('een bon zonder leesbare tijd blijft op zijn kassadag', () => {
        expect(dagVanBon({ bedrijfsdag: '2027-01-05' })).toBe('2027-01-05');
        expect(dagVanBon({ bedrijfsdag: '2027-01-05', gebeurd_at: 'x' })).toBe('2027-01-05');
        expect(dagVanBon({ bedrijfsdag: '2027-01-05', gebeurd_at: '2027-01-06T10:00:00Z' })).toBe('2027-01-06');
    });
});

describe('een kassadag die nog openstaat', () => {
    const open = (dag: string, geopend: string, apparaat_id = 'a') => ({ apparaat_id, bedrijfsdag: dag, geopend });
    const NU = new Date('2027-01-06T10:00:00Z');
    it('na het afsluiten meteen weer geopend onder dezelfde datum: die staat nog open', () => {
        const r = openKassadag([open('2027-01-05', '2027-01-05T08:00:00Z'), open('2027-01-05', '2027-01-05T16:45:20Z')], [{ apparaat_id: 'a', gesloten_at: '2027-01-05T16:45:10Z' }], NU);
        expect(r).toEqual({ dag: '2027-01-05', nu: '2027-01-06', teltMee: true });
        expect(openKassadagZin(r!)).toBe('De kassadag van dinsdag 5 januari staat nog open. Wat je nu afrekent, telt voor de kassa en de btw nog bij die dag. Sluit de dag af op de kassa en open hem daarna met de datum van vandaag.');
    });
    it('afgesloten, van vandaag of van een andere tablet: niets te melden', () => {
        expect(openKassadag([open('2027-01-05', '2027-01-05T08:00:00Z')], [{ apparaat_id: 'a', gesloten_at: '2027-01-05T17:00:00Z' }], NU)).toBeNull();
        expect(openKassadag([open('2027-01-06', '2027-01-06T08:00:00Z'), open('2027-01-05', '2027-01-05T08:00:00Z')], [], NU)).toBeNull();
        expect(openKassadag([open('2027-01-05', '2027-01-05T08:00:00Z')], [{ apparaat_id: 'b', gesloten_at: '2027-01-05T17:00:00Z' }], NU)?.dag).toBe('2027-01-05');
    });
    it('na anderhalve dag vallen nieuwe bonnen er niet meer onder; dan zegt hij dat ook niet', () => {
        const r = openKassadag([open('2027-01-04', '2027-01-04T08:00:00Z')], [], NU)!;
        expect(r.teltMee).toBe(false);
        expect(openKassadagZin(r)).toBe('De kassadag van maandag 4 januari staat nog open. Sluit hem af op de kassa.');
    });
    it('noemt de jaargrens en de kwartaalgrens', () => {
        expect(openKassadagZin({ dag: '2026-12-31', nu: '2027-01-02', teltMee: true })).toContain('Zo komt verkoop uit 2027 nog bij 2026.');
        expect(openKassadagZin({ dag: '2027-03-31', nu: '2027-04-01', teltMee: true })).toContain('Zo komt verkoop van dit kwartaal nog bij het vorige.');
    });
});
