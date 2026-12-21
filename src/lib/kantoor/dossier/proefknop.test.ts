import { describe, expect, it } from 'vitest';
import { beoordeel, genummerd, magProefknop, PROEF_BRANCH, PROEF_MODEL } from './proefknop';
import { F_TEST_001_AI } from './proef';

const S = 'x'.repeat(32);
const preview = { VERCEL_ENV: 'preview', VERCEL_GIT_COMMIT_REF: PROEF_BRANCH, KANTOOR_PROEF_SLEUTEL: S, ANTHROPIC_API_KEY: 'k', KANTOOR_PROEF_TEKST: 'factuur' };

describe('Proefknop LEES-05', () => {
    it('werkt in de testversie van deze branch met de juiste sleutel', () => {
        expect(magProefknop(preview, S)).toBe(true);
    });
    it('werkt NIET in productie, ook niet met de juiste sleutel', () => {
        expect(magProefknop({ ...preview, VERCEL_ENV: 'production' }, S)).toBe(false);
        expect(magProefknop({ ...preview, VERCEL_ENV: 'production', VERCEL_GIT_COMMIT_REF: 'main' }, S)).toBe(false);
    });
    it('werkt niet op een andere branch, zonder sleutel, met een korte sleutel of zonder AI-sleutel', () => {
        expect(magProefknop({ ...preview, VERCEL_GIT_COMMIT_REF: 'main' }, S)).toBe(false);
        expect(magProefknop(preview, null)).toBe(false);
        expect(magProefknop({ ...preview, KANTOOR_PROEF_SLEUTEL: 'kort' }, 'kort')).toBe(false);
        expect(magProefknop({ ...preview, ANTHROPIC_API_KEY: undefined }, S)).toBe(false);
        expect(magProefknop({}, S)).toBe(false);
        expect(magProefknop({ ...preview, KANTOOR_PROEF_TEKST: '' }, S)).toBe(false);
        expect(magProefknop({ ...preview, KANTOOR_PROEF_SLEUTEL: 'uit' }, 'uit')).toBe(false);
    });
    it('gebruikt alleen het goedkoopste model', () => {
        expect(PROEF_MODEL).toBe('claude-haiku-4-5');
    });
    it('een goed antwoord wordt gekeurd en de som sluit', () => {
        const u = beoordeel('```json\n' + JSON.stringify(F_TEST_001_AI) + '\n```');
        expect(u.gelukt).toBe(true);
        if (u.gelukt) { expect(u.lezing.regels[0].aantal).toBe(2); expect(u.natelling.sluit).toBe(true); }
    });
    it('geen JSON = niet gelukt, niets gegokt', () => {
        expect(beoordeel('Sorry, ik kan dit niet lezen.')).toEqual({ gelukt: false, reden: 'geen geldige JSON' });
    });
});

/* Het echte antwoord van claude-haiku-4-5 op 21-12-2026 (één aanroep, 507 in / 761 uit, € 0,004). */
const ECHT_21_12 = {
    kop: {
        factuurnummer: { waarde: 'F-TEST-001', bron: 'Factuur F-TEST-001' }, datum: { waarde: '2026-12-21', bron: 'Factuurdatum 2026-12-21' },
        valuta: { waarde: 'EUR', bron: 'Valuta EUR' }, leverancierNaam: { waarde: 'Brouwerij Test', bron: 'Brouwerij Test' },
        btwNummer: { waarde: 'NL000000000B01', bron: 'Btw-nummer NL000000000B01' }, kvk: { waarde: '00000001', bron: 'KvK 00000001' },
        iban: { waarde: null }, orderref: { waarde: 'PO-TEST-001', bron: 'Uw referentie PO-TEST-001' },
        totaalExclCents: { waarde: 12480, bron: 'Totaal excl. btw 124,80' }, btwCents: { waarde: [{ pct: 21, cents: 2621 }], bron: 'Btw 21% 26,21' },
    },
    regels: [{ vindplaats: { pagina: 1, regel: 0 }, velden: {
        omschrijving: { waarde: 'Schoonoorder Blond 33cl, doos 24 stuks', bron: 'Art. 4711 Schoonoorder Blond 33cl, doos 24 stuks' },
        leverancierscode: { waarde: '4711', bron: 'Art. 4711' }, aantal: { waarde: 2, bron: '2' }, eenheid: { waarde: 'doos', bron: 'doos' },
        inhoud: { waarde: null }, prijsCents: { waarde: 6240, bron: '62,40' }, regeltotaalCents: { waarde: 12480, bron: '124,80' }, btwPct: { waarde: 21, bron: '21%' } } }],
};

describe('LEES-05 echte AI-lezing (21-12-2026)', () => {
    it('LEES-05 echt: de kop klopt; de regel wordt door de strengere vindplaatscontrole afgekeurd (regel 0, geen regeltekst)', () => {
        const u = beoordeel(JSON.stringify(ECHT_21_12));
        expect(u.gelukt).toBe(true);
        if (!u.gelukt) return;
        expect(u.lezing.kop.factuurnummer).toBe('F-TEST-001');
        expect(u.lezing.kop.totaalExclCents).toBe(12480);
        expect(u.lezing.regels[0]).toMatchObject({ aantal: null, prijsCents: null, regeltotaalCents: null, vindplaats: null });
        expect(u.lezing.nietGevonden).toContain('regel1.vindplaats');
        expect(u.natelling.sluit).toBe(false);
    });
});

describe('Proefknop: plek en velden', () => {
    it('regels krijgen een voorvoegsel met pagina en regel', () => {
        expect(genummerd('a\nb\fc').split('\n')).toEqual(['p1 r1 | a', 'p1 r2 | b', 'p2 r1 | c']);
    });
    it('elk veld komt terug met waarde, bron en plek', () => {
        const u = beoordeel(JSON.stringify(F_TEST_001_AI));
        expect(u.gelukt).toBe(true);
        if (!u.gelukt) return;
        expect(u.velden).toContainEqual({ veld: 'kop.factuurnummer', waarde: 'F-TEST-001', bron: 'Factuur F-TEST-001', plek: 'p1 r3' });
        expect(u.velden).toContainEqual({ veld: 'regel1.aantal', waarde: 2, bron: '| 2 |', plek: 'p1 r7' });
        expect(u.velden).toContainEqual({ veld: 'kop.iban', waarde: null, bron: '', plek: 'leeg' });
    });
});
