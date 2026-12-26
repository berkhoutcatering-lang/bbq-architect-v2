import { describe, expect, it } from 'vitest';
import { computeBalans, computeBtwAangifte, computeConcentration, computeResultatenrekening, type KassaRegel } from './financeAnalytics';
import { btwPerTarief, groei, jaaromzet, jaaromzetTekst, perMaand } from './jaaromzet';

const factuur = (datum: string, bedrag: number, status = 'betaald') => ({ datum, status, items: [{ qty: 1, prijs: bedrag, btw: 9 }] });
const kassa: KassaRegel[] = [
    { datum: '2026-08-29', btw_pct: 9, omzet: 500, btw: 45 },
    { datum: '2026-12-01', btw_pct: 9, omzet: 100.1, btw: 9.01, bron: 'toonbank' },
    { datum: '2026-12-24', btw_pct: 21, omzet: 50.2, btw: 10.54, bron: 'toonbank' },
    { datum: '2026-12-24', btw_pct: 9, omzet: 30, btw: 2.7, bron: 'webshop' },
    { datum: '2025-12-24', btw_pct: 9, omzet: 999, btw: 90, bron: 'toonbank' },
];
const facturen = [factuur('2026-08-31', 200), factuur('2026-12-05', 80, 'verzonden'), factuur('2026-12-06', 70, 'concept'), factuur('2026-12-07', 60, 'geannuleerd'), factuur('2025-06-01', 40)];

describe('jaaromzet', () => {
    it('telt kassa, webshop en facturen op, zonder btw, en houdt ze uit elkaar', () => {
        expect(jaaromzet(facturen, kassa, 2026)).toMatchObject({ jaar: 2026, totaal: 960.3, kassa: 650.3, webshop: 30, facturen: 280, aantalFacturen: 2 });
    });
    it('zet alles in de goede maand; een maand zonder verkoop is nul', () => {
        const m = jaaromzet(facturen, kassa, 2026).maanden;
        expect(m).toHaveLength(12);
        expect(m[7]).toEqual({ maand: '2026-08', kassa: 500, webshop: 0, facturen: 200, totaal: 700 });
        expect(m[11]).toEqual({ maand: '2026-12', kassa: 150.3, webshop: 30, facturen: 80, totaal: 260.3 });
        expect(m[0].totaal).toBe(0);
    });
    it('telt tot en met een dag, om twee jaren eerlijk naast elkaar te zetten', () => {
        expect(jaaromzet(facturen, kassa, 2026, '2026-12-05').totaal).toBe(880.1);
    });
    it('is precies de omzet van de btw-aangifte', () => {
        const jaar = { year: 2026, quarter: 4 as const, start_date: '2026-01-01', end_date: '2026-12-31', deadline: '2027-01-31', days_until_deadline: 0, is_open: true };
        const r = computeBtwAangifte(facturen, [], jaar, kassa);
        expect(jaaromzet(facturen, kassa, 2026).totaal).toBeCloseTo(r.rubriek_1a.omzet + r.rubriek_1b.omzet, 2);
    });
    it('rekent door als een aantal of prijs als tekst is opgeslagen', () => {
        expect(jaaromzet([{ datum: '2026-01-02', status: 'betaald', items: [{ qty: '2', prijs: '10.5' }] } as never], [], 2026).totaal).toBe(21);
    });
});

describe('groei', () => {
    it('zonder omzet vorig jaar is er niets te vergelijken', () => expect(groei(100, 0)).toBeNull());
    it('verschil in euro en procent', () => expect(groei(150, 100)).toEqual({ absoluut: 50, pct: 50 }));
});

describe('perMaand: kleiner pakketje, zelfde cijfers', () => {
    const klein = perMaand(kassa);
    it('voegt regels van dezelfde maand, bron en btw samen', () => {
        const extra = perMaand([...kassa, { datum: '2026-12-09', btw_pct: 9, omzet: 1, btw: 0.09, bron: 'toonbank', omschrijving: 'Bon 7' }]);
        expect(extra).toHaveLength(klein.length);
        expect(extra.find((r) => r.datum === '2026-12-01' && r.bron === 'toonbank' && r.btw_pct === 9)).toMatchObject({ omzet: 101.1, btw: 9.1 });
    });
    it('geeft dezelfde jaaromzet', () => expect(jaaromzet(facturen, klein, 2026)).toEqual(jaaromzet(facturen, kassa, 2026)));
    it('laat een regel zonder tarief bestaan', () => expect(perMaand([{ datum: '2026-01-05', btw_pct: null, omzet: 5, btw: 0 }])).toEqual([{ datum: '2026-01-01', btw_pct: null, omzet: 5, btw: 0, bron: 'kassa_oud' }]));
});

describe('de winst-en-verliesrekening en de balans tellen de kassa mee', () => {
    it('omzet, resultaat en marge', () => {
        const r = computeResultatenrekening(facturen, [{ datum: '2026-12-02', netto_bedrag: 460.3 }], 2026, kassa);
        expect(r).toMatchObject({ omzet: 960.3, omzet_facturen: 2, kosten_totaal: 460.3, resultaat: 500, marge_pct: 52.1 });
        expect(r.per_maand[11]).toEqual({ maand: '2026-12', omzet: 260.3, kosten: 460.3, resultaat: -200 });
        expect(r.per_maand[7]).toEqual({ maand: '2026-08', omzet: 700, kosten: 0, resultaat: 700 });
    });
    it('de btw op kassaverkoop is een schuld', () => {
        expect(computeBalans([], [], 2026, kassa).btw_schuld).toBe(67.25);
        expect(computeBalans([], [], 2026).btw_schuld).toBe(0);
    });
});

describe('jaaromzetTekst (voor de chat)', () => {
    it('noemt het totaal, waar het vandaan komt en alleen de maanden met omzet', () => {
        const t = jaaromzetTekst(jaaromzet(facturen, kassa, 2026)).map((r) => r.replace(/\s/g, ' '));
        expect(t[0]).toBe('Omzet 2026, zonder btw: € 960,30 (kassa € 650,30, webshop € 30,00, facturen € 280,00).');
        expect(t.filter((r) => r.startsWith('- '))).toEqual(['- augustus: € 700,00 (kassa € 500,00, facturen € 200,00)', '- december: € 260,30 (kassa € 150,30, webshop € 30,00, facturen € 80,00)']);
    });
    it('zet twee jaren onder elkaar en legt de telling één keer uit', () => {
        const t = jaaromzetTekst(jaaromzet(facturen, kassa, 2026), jaaromzet(facturen, kassa, 2025));
        expect(t.filter((r) => r.startsWith('Omzet '))).toHaveLength(2);
        expect(t.filter((r) => r.includes('btw-aangifte'))).toHaveLength(1);
    });
    it('een jaar zonder omzet zegt dat gewoon', () => expect(jaaromzetTekst(jaaromzet([], [], 2025))).toEqual(['In 2025 staat er geen omzet in BBQ Architect.']));
});

describe('btwPerTarief', () => {
    it('telt de btw van de kassa mee zoals de kassa hem vastlegde, en die van facturen per tarief', () => {
        expect(btwPerTarief(facturen, kassa, 2026)).toEqual([
            { pct: 21, netto: 50.2, btw: 10.54 },
            { pct: 9, netto: 910.1, btw: 81.91 },
        ]);
    });
    it('laat verkoop zonder tarief apart staan in plaats van te raden', () => {
        expect(btwPerTarief([], [{ datum: '2026-01-05', btw_pct: null, omzet: 5, btw: 0 }], 2026)).toEqual([{ pct: null, netto: 5, btw: 0 }]);
    });
});

describe('klantaandeel in de omzet', () => {
    const f = [{ ...factuur('2026-08-31', 400), client_naam: 'Testklant' }, { ...factuur('2026-09-30', 100), client_naam: 'Ander' }];
    it('is het aandeel in de hele omzet, dus met kassa en webshop erbij', () => {
        expect(computeConcentration(f)).toMatchObject({ top_client_pct: 80, warning: true });
        expect(computeConcentration(f, 1500)).toMatchObject({ top_client_pct: 20, warning: false, totaal_omzet: 2000 });
    });
});
