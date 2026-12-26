import type Anthropic from '@anthropic-ai/sdk';
import { describe, expect, it } from 'vitest';
import { bonBerichten, bonZin as bonZinEcht, commitBody, naCommit, naExtract, type BonKaart } from './bon';
import { naarWeergave } from './weergave';

/* Leesbaar vergelijken: de harde spatie na € als gewone spatie. */
const bonZin = (k: BonKaart) => bonZinEcht(k).replace(/\u00a0/g, ' ');

const NU = new Date('2026-12-03T09:42:00Z');

const EXTRACT = {
    ok: true,
    source_type: 'camera',
    bon_preview: { leverancier_naam: 'Sligro', leverancier_id: 7, datum: '2026-12-02', totaal_bedrag: 84.2, netto_bedrag: 77.25, btw_laag_bedrag: 6.95, btw_hoog_bedrag: 0 },
    items_with_suggestions: [{ naam: 'Boter', aantal: 2, unit: 'kg', prijs: 9.5, btw_pct: 9, totaal: 19, inventory_id: null, inventory_naam: null, match_confidence: 'none' }],
    leverancier_state: 'auto_matched',
    image_hash: 'abc',
    mime_type: 'image/jpeg',
    ocr_engine: 'haiku-vision',
    confidence: 0.92,
    ai_cost_eur_cents: 1,
    reconciliation: { status: 'ok' },
    ai_passes: [],
};

describe('naExtract', () => {
    it('een gelezen bon gaat door naar bewaren', () => {
        expect(naExtract(200, EXTRACT)).toEqual({ soort: 'lees', extract: EXTRACT });
    });
    it('stond er al in: kaartje naar de bestaande bon, niets nieuws bewaard', () => {
        const u = naExtract(409, { error: 'duplicate', duplicate_bon_id: 12, duplicate_winkel: 'Sligro', duplicate_datum: '2026-12-02', duplicate_totaal: 84.2 });
        expect(u).toEqual({ soort: 'klaar', kaart: { soort: 'bon', bonId: 12, winkel: 'Sligro', datum: '2026-12-02', totaal: 84.2, staat: 'al_bewaard', nakijken: [] } });
    });
    it('AI-tegoed op: de melding van de bonnenlezer', () => {
        expect(naExtract(429, { error: 'ai_cap_exceeded', message: 'Je maandplafond is bereikt.' })).toEqual({ soort: 'fout', fout: 'Je maandplafond is bereikt.' });
    });
    it('niet te lezen: eerlijk zeggen, niets bewaren', () => {
        expect(naExtract(422, { error: 'extract_failed', message: 'AI kon de bon niet uitlezen. Probeer een scherpere foto.' })).toEqual({ soort: 'fout', fout: 'AI kon de bon niet uitlezen. Probeer een scherpere foto.' });
    });
    it('geen bedrag en geen regels: geen bon, niets bewaren', () => {
        const leeg = { ...EXTRACT, bon_preview: { ...EXTRACT.bon_preview, totaal_bedrag: 0 }, items_with_suggestions: [] };
        expect(naExtract(200, leeg)).toEqual({ soort: 'fout', fout: 'Ik zie geen bedrag op deze foto. Is het wel een bon? Probeer een scherpere foto.', geenBon: true });
    });
    it('de lezer zag het papier en het is geen bon: dat is iets anders dan een storing', () => {
        expect(naExtract(422, { error: 'extract_failed', message: 'Dit zijn voorwaarden.', geen_bon: true })).toEqual({ soort: 'fout', fout: 'Dit zijn voorwaarden.', geenBon: true });
        expect(naExtract(422, { error: 'extract_failed', message: '529 overloaded', geen_bon: false })).toEqual({ soort: 'fout', fout: '529 overloaded' });
    });
    it('niets gevonden terwijl een deel van de lezer wegviel: storing, geen oordeel over het papier', () => {
        const half = { ...EXTRACT, geen_bon: false, bon_preview: { ...EXTRACT.bon_preview, totaal_bedrag: 0 }, items_with_suggestions: [] };
        expect(naExtract(200, half)).toEqual({ soort: 'fout', fout: 'De bon kon niet gelezen worden. Probeer het opnieuw.' });
    });
    it('onbekende fout zonder melding', () => {
        expect(naExtract(500, null)).toEqual({ soort: 'fout', fout: 'De bon kon niet gelezen worden. Probeer het opnieuw.' });
    });
});

describe('commitBody', () => {
    it('neemt de uitlezing over zoals /bonnen dat doet, met het bestand erbij', () => {
        const b = commitBody(EXTRACT, { dataUrl: 'data:image/jpeg;base64,AAAA', naam: 'bon.jpg' });
        expect(b).toMatchObject({
            bon_preview: EXTRACT.bon_preview,
            items: EXTRACT.items_with_suggestions,
            image_hash: 'abc', mime_type: 'image/jpeg', source_type: 'camera', ocr_engine: 'haiku-vision',
            confidence: 0.92, ai_cost_eur_cents: 1, file_data_url: 'data:image/jpeg;base64,AAAA', file_name: 'bon.jpg',
            reconciliation_status: 'ok', ai_passes: [],
        });
        expect(b).not.toHaveProperty('new_leverancier_naam');
    });
});

describe('naCommit', () => {
    it('bewaard: kaartje met winkel, datum en bedrag uit de uitlezing', () => {
        expect(naCommit(EXTRACT, 200, { ok: true, bon_id: 31 })).toEqual({ soort: 'klaar', kaart: { soort: 'bon', bonId: 31, winkel: 'Sligro', datum: '2026-12-02', totaal: 84.2, staat: 'bewaard', nakijken: [] } });
    });
    it('al bewaard (409 met bon_id) is geen fout', () => {
        expect(naCommit(EXTRACT, 409, { ok: false, error: 'duplicate', bon_id: 12 })).toMatchObject({ soort: 'klaar', kaart: { bonId: 12, staat: 'al_bewaard' } });
    });
    it('bewaren mislukt: fout, zonder te doen alsof', () => {
        expect(naCommit(EXTRACT, 500, { ok: false, error: 'insert_failed' })).toEqual({ soort: 'fout', fout: 'De bon is gelezen maar kon niet bewaard worden. Probeer het opnieuw.' });
    });
    it('twijfel komt op het kaartje: bedragen kloppen niet, geen datum, leverancier onbekend', () => {
        const twijfel = { ...EXTRACT, bon_preview: { ...EXTRACT.bon_preview, datum: null, leverancier_id: null }, leverancier_state: 'new_suggested', reconciliation: { status: 'mismatch' } };
        const u = naCommit(twijfel, 200, { ok: true, bon_id: 31 });
        expect(u.soort === 'klaar' && u.kaart.nakijken).toEqual([
            'De regels tellen niet op tot het totaal.',
            'Geen datum gevonden.',
            'Leverancier nog niet gekoppeld.',
        ]);
    });
});

const KAART: BonKaart = { soort: 'bon', bonId: 31, winkel: 'Sligro', datum: '2026-12-02', totaal: 84.2, staat: 'bewaard', nakijken: [] };

describe('bonZin', () => {
    it('harde spatie tussen € en het bedrag', () => {
        expect(bonZinEcht(KAART)).toContain('€\u00a084,20');
    });
    it('bewaard', () => {
        expect(bonZin(KAART)).toBe('Bon van Sligro van 2 december, € 84,20, staat in het bonnenkistje.');
    });
    it('al bewaard', () => {
        expect(bonZin({ ...KAART, staat: 'al_bewaard' })).toBe('Deze bon stond al in het bonnenkistje: Sligro van 2 december, € 84,20.');
    });
    it('zonder winkel en datum verzint hij niets', () => {
        expect(bonZin({ ...KAART, winkel: null, datum: null })).toBe('Bon van € 84,20 staat in het bonnenkistje.');
    });
    it('met twijfel', () => {
        expect(bonZin({ ...KAART, nakijken: ['Geen datum gevonden.'] })).toBe('Bon van Sligro van 2 december, € 84,20, staat in het bonnenkistje. Kijk hem daar even na.');
    });
});

describe('bonBerichten + weergave', () => {
    it('komt in het gesprek als jouw bonnetje en mijn kaartje', () => {
        const [jij, souschef] = bonBerichten(KAART, NU);
        expect(jij.role).toBe('user');
        expect(souschef).toEqual({ role: 'assistant', content: [{ type: 'text', text: bonZinEcht(KAART) }] });
        const w = naarWeergave([jij, souschef], {});
        expect(w).toEqual([
            { rol: 'jij', tekst: 'Bonnetje', foto: true, kaarten: [] },
            { rol: 'souschef', tekst: bonZinEcht(KAART), foto: false, kaarten: [KAART] },
        ]);
    });
    it('Claude leest de bon mee (winkel en bedrag staan in de tekst)', () => {
        const [jij] = bonBerichten(KAART, NU);
        const tekst = JSON.stringify(jij.content);
        expect(tekst).toContain('Nu: donderdag 3 december 2026');
        expect(tekst).toContain('Sligro');
        expect(tekst).toContain('84.2');
        expect(tekst).toContain('bedragen in euro');
    });
    it('een oudere bonregel (zonder "bedragen in euro") wordt nog herkend', () => {
        const oud: Anthropic.MessageParam = { role: 'user', content: [{ type: 'text', text: 'Bonnetje' }, { type: 'text', text: `Bon in het bonnenkistje gezet: ${JSON.stringify(KAART)}` }] };
        expect(naarWeergave([oud], {})[1].kaarten).toEqual([KAART]);
    });
});

describe('bonBerichten, stil', () => {
    it('zonder de regel "Bonnetje": de foto stond al in het gesprek', () => {
        const [jij] = bonBerichten(KAART, NU, { stil: true });
        const teksten = (jij.content as { text: string }[]).map((b) => b.text);
        expect(teksten).toHaveLength(2);
        expect(teksten).not.toContain('Bonnetje');
        expect(teksten[1]).toContain('Sligro');
    });
});
