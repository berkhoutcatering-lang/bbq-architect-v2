import { describe, expect, it } from 'vitest';
import { bestVerkocht, rapportWeek, verschilZin, verschovenZin, weekrapport, type VerkoopRegel } from './rapport';

const bon = (bedrijfsdag: string, eur: number, over = {}) => ({ bedrijfsdag, status: 'afgerond', soort: 'verkoop', omzet_incl_cents: Math.round(eur * 100), ...over });

describe('welke week', () => {
    it('maandag tot en met zaterdag: de week die af is', () => {
        for (const dag of ['2027-01-04', '2027-01-05', '2027-01-09']) expect(rapportWeek(dag)).toEqual({ van: '2026-12-28', tot: '2027-01-03', voorlopig: false });
    });
    it('zondag: de week die net voorbij is, nog voorlopig', () => {
        expect(rapportWeek('2027-01-03')).toEqual({ van: '2026-12-28', tot: '2027-01-03', voorlopig: true });
    });
});

describe('weekrapport', () => {
    const bonnen = [
        bon('2026-12-22', 100), bon('2026-12-27', 50),
        bon('2026-12-29', 80), bon('2026-12-29', 20), bon('2027-01-02', 200), bon('2027-01-02', -25, { soort: 'tegenbon' }), bon('2027-01-02', 999, { status: 'geannuleerd' }),
        bon('2027-01-05', 70),
    ];
    const online = [{ betaald_cents: 4000, betaald_at: '2026-12-30T12:00:00Z' }];
    it('telt de week zoals de Toonbank dat doet', () => {
        const r = weekrapport({ bonnen, online, regels: [], facturen: [] }, '2027-01-04');
        expect(r).toMatchObject({ van: '2026-12-28', tot: '2027-01-03', cents: 31500, onlineCents: 4000, bonnen: 3, vorigeCents: 15000, perBonCents: 9167, beste: { dag: '2027-01-02', cents: 17500 } });
    });
    it('laat dinsdag tot en met zaterdag altijd zien, zondag en maandag alleen met omzet', () => {
        expect(weekrapport({ bonnen, online: [], regels: [], facturen: [] }, '2027-01-04').dagen.map((d) => d.dag)).toEqual(['2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
        expect(weekrapport({ bonnen: [...bonnen, bon('2027-01-03', 10)], online: [], regels: [], facturen: [] }, '2027-01-04').dagen.at(-1)).toEqual({ dag: '2027-01-03', cents: 1000 });
    });
    it('een kassadag die te lang openstond: de dagen zijn echt, het weektotaal blijft op de kassadag', () => {
        const over = [
            bon('2026-12-27', 40, { gebeurd_at: '2026-12-28T10:00:00Z' }), /* maandag verkocht, kassadag van zondag ervoor */
            bon('2026-12-29', 80, { gebeurd_at: '2026-12-29T10:00:00Z' }), bon('2026-12-29', 20, { gebeurd_at: '2026-12-30T10:00:00Z' }),
            bon('2027-01-03', 60, { gebeurd_at: '2027-01-04T09:00:00Z' }),
        ];
        const r = weekrapport({ bonnen: over, online: [], regels: [], facturen: [] }, '2027-01-05');
        expect(r.cents).toBe(16000);
        expect(Object.fromEntries(r.dagen.map((d) => [d.dag, d.cents]))).toEqual({ '2026-12-28': 4000, '2026-12-29': 8000, '2026-12-30': 2000, '2026-12-31': 0, '2027-01-01': 0, '2027-01-02': 0 });
        expect(r.verschoven).toEqual({ naDeWeekCents: 6000, bijVorigeCents: 4000 });
        expect(verschovenZin(r)).toContain('60,00 mee die in een andere week is verkocht');
        expect(verschovenZin({})).toBeNull();
    });
    it('zonder bonnen geen gemiddelde en geen beste dag', () => {
        expect(weekrapport({ bonnen: [], online: [], regels: [], facturen: [] }, '2027-01-04')).toMatchObject({ cents: 0, perBonCents: null, beste: null, best: [] });
    });
    it('verstuurde facturen staan apart, een concept telt niet', () => {
        const f = (status: string, datum = '2026-12-30') => ({ status, datum, items: [{ desc: 'x', qty: 1, prijs: 100, btw: 9 }] });
        expect(weekrapport({ bonnen: [], online: [], regels: [], facturen: [f('verzonden'), f('betaald'), f('concept'), f('geannuleerd'), f('verzonden', '2026-12-20')] }, '2027-01-04').facturen).toEqual({ aantal: 2, cents: 21800, bijKassabon: 0 });
    });
    it('zegt hoeveel facturen bij een kassabon horen: die omzet staat al in de week', () => {
        const f = (desc: string) => ({ status: 'betaald', datum: '2026-12-30', items: [{ desc, qty: 1, prijs: 100, btw: 9 }] });
        expect(weekrapport({ bonnen: [], online: [], regels: [], facturen: [f('Catering'), f('Factuur bij kassabon 000001')] }, '2027-01-04').facturen).toEqual({ aantal: 2, cents: 21800, bijKassabon: 1 });
    });
});

describe('best verkocht', () => {
    const regel = (naam: string | null, eur: number, dag = '2026-12-29'): VerkoopRegel => ({ naam, bedrag_cents: eur * 100, bedrijfsdag: dag });
    it('op bedrag, retour eraf, zonder cadeaubonnen en naamloze regels', () => {
        expect(bestVerkocht([regel('Ossenworst', 10), regel('Rollade', 30), regel('Ossenworst', 25), regel('Rollade', -30), regel('Cadeaubon', 500), regel(null, 90)], '2026-12-28', '2027-01-03'))
            .toEqual([{ naam: 'Ossenworst', cents: 3500 }]);
    });
    it('hooguit vijf, en alleen deze week', () => {
        const r = bestVerkocht([...'abcdefg'].map((n, i) => regel(n, i + 1)).concat(regel('oud', 99, '2026-12-20')), '2026-12-28', '2027-01-03');
        expect(r.map((x) => x.naam)).toEqual(['g', 'f', 'e', 'd', 'c']);
    });
});

describe('vergelijking in gewone taal', () => {
    it.each([
        [30000, 25000, '€ 50,00 meer dan de week ervoor'],
        [20000, 25000, '€ 50,00 minder dan de week ervoor'],
        [25000, 25000, 'Precies evenveel als de week ervoor'],
        [25000, 0, 'De week ervoor was er geen omzet'],
    ])('%i na %i', (nu, vorig, zin) => expect(verschilZin(nu, vorig).replace(/\u00a0/g, ' ')).toBe(zin));
});
