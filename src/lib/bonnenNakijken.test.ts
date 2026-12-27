import { describe, expect, it } from 'vitest';
import { blijftStaan, isOpen, kaartSleutel, keurInvoer, nakijkBon, perKwartaal, watMist, type BonRijRuw, type NakijkBon } from './bonnenNakijken';

const VANDAAG = '2026-12-27';
const ruw = (o: Partial<BonRijRuw> = {}): BonRijRuw => ({
    id: 1, datum: '2026-11-03', winkel: 'Proefgroothandel', totaal_bedrag: '109.00', netto_bedrag: '100', btw_laag_bedrag: '9', btw_hoog_bedrag: '0', btw_verlegd: null, zakelijk_pct: null,
    rgs_code: 'WKprIng', ai_classify_status: 'manual', leverancier_id: 4, file_path: 'x.pdf', locked_at: null, voorbelasting_bevestigd: false, updated_at: 'v1', leveranciers: null, ...o,
});
const bon = (o: Partial<BonRijRuw> = {}): NakijkBon => nakijkBon(ruw(o));
const ids = (o: Partial<BonRijRuw>, extra = {}) => watMist(bon(o), VANDAAG, extra).map((m) => m.id);
const goed = { datum: '2026-11-03', totaal: 109, netto: 100, btw9: 9, btw21: 0, verlegd: null, rgs: 'WKprIng', zakelijkPct: 100 } as const;

describe('wat mist er aan een bon', () => {
    it('zegt niets over een bon die klopt, ook met een paar cent afronding', () => {
        expect(ids({})).toEqual([]);
        expect(ids({ totaal_bedrag: '109.04' })).toEqual([]);
        expect(ids({ totaal_bedrag: '-109', netto_bedrag: '-100', btw_laag_bedrag: '-9' })).toEqual([]);
    });
    it('maakt van niet gelezen nooit nul', () => {
        expect(bon({ totaal_bedrag: null }).totaal).toBeNull();
        expect(ids({ totaal_bedrag: null })).toEqual(['totaal']);
        expect(ids({ netto_bedrag: 0, btw_laag_bedrag: 0 })).toEqual(['netto']);
        expect(ids({ netto_bedrag: 109, btw_laag_bedrag: null, btw_hoog_bedrag: null })).toEqual(['btw']);
    });
    it('ziet een totaal zonder btw en een telling die niet klopt', () => {
        expect(ids({ totaal_bedrag: 100, netto_bedrag: 100, btw_laag_bedrag: 0, btw_hoog_bedrag: 21 })).toEqual(['telt']);
        expect(ids({ totaal_bedrag: 130, netto_bedrag: 100, btw_laag_bedrag: 0, btw_hoog_bedrag: 30 })).toEqual(['hoog']);
    });
    it('alles nul is niet gelezen, en btw met een ander teken klopt niet', () => {
        expect(ids({ totaal_bedrag: 0, netto_bedrag: 0, btw_laag_bedrag: 0 })).toEqual(['totaal']);
        expect(ids({ totaal_bedrag: -79, netto_bedrag: -100, btw_laag_bedrag: 0, btw_hoog_bedrag: 21 })).toEqual(['teken']);
    });
    it('ziet een dichte maand, een vastgezet kwartaal en een vreemd jaar', () => {
        const dicht = { maanden: ['2026-10'], kwartalen: ['2026-3'] };
        expect(watMist(bon({ datum: '2026-10-31' }), VANDAAG, { dicht })).toMatchObject([{ id: 'dicht', nodig: true, tekst: expect.stringContaining('Oktober 2026 is afgesloten') }]);
        expect(watMist(bon({ datum: '2026-09-30' }), VANDAAG, { dicht })).toMatchObject([{ id: 'dicht', tekst: expect.stringContaining('Derde kwartaal 2026 is al vastgezet') }]);
        expect(ids({}, { dicht })).toEqual([]);
        expect(ids({ datum: '0026-11-03' })).toEqual(['oud']);
        expect(ids({ datum: '2023-11-03' })).toEqual(['jaar']);
    });
    it('een bon die al meetelt blijft in een dichte periode zoals hij is', () => {
        const dicht = { maanden: ['2026-10'], kwartalen: ['2026-3'] };
        expect(blijftStaan('2026-09-30', dicht)).toBe('Derde kwartaal 2026 is al vastgezet voor de aangifte. Deze bon telt daar al in mee en blijft zoals hij is.');
        expect(blijftStaan('2026-10-31', dicht)).toContain('Oktober 2026 is afgesloten');
        for (const d of ['2026-11-01', '2025-09-30', null]) expect(blijftStaan(d, dicht), String(d)).toBeNull();
    });
    it('staat bij een bevestigde bon alleen de kostensoort nog open, dan zegt hij waar dat nog kan', () => {
        const dicht = { maanden: ['2026-10'], kwartalen: ['2026-3'] }, open = { voorbelasting_bevestigd: true, ai_classify_status: 'twijfel' };
        const zegt = (datum: string) => watMist(bon({ ...open, datum }), VANDAAG, { dicht }).find((m) => m.id === 'dicht');
        expect(zegt('2026-09-30')).toMatchObject({ nodig: true, tekst: expect.stringMatching(/telt daar al in mee.*Alleen de kostensoort kun je nog kiezen/) });
        expect(zegt('2026-10-31')!.tekst).toBe(blijftStaan('2026-10-31', dicht));
        expect(zegt('2026-11-03')).toBeUndefined();
    });
    it('veranderde de bon ergens anders, dan is het een nieuwe kaart', () => {
        expect(kaartSleutel(bon())).toBe(kaartSleutel(bon()));
        expect(kaartSleutel(bon({ updated_at: 'v2' }))).not.toBe(kaartSleutel(bon()));
        expect(kaartSleutel(bon({ id: 2 }))).not.toBe(kaartSleutel(bon()));
    });
    it('een foto die nog in de rij zelf zit telt ook als foto', () => {
        expect(nakijkBon(ruw({ file_path: null })).heeftBestand).toBe(false);
        expect(nakijkBon(ruw({ file_path: null }), new Set([1])).heeftBestand).toBe(true);
    });
    it('dubbel en eigen naam vragen een eigen ja', () => {
        expect(watMist(bon(), VANDAAG, { andere: [bon({ id: 2 })] })).toMatchObject([{ id: 'dubbel', vraagt: true }]);
        expect(watMist(bon(), VANDAAG, { eigenNaam: 'Proefgroothandel' })).toMatchObject([{ id: 'eigen', vraagt: true }]);
    });
    it('vraagt na bij geen btw, en is stil bij verlegd', () => {
        const geen = { totaal_bedrag: 144, netto_bedrag: 144, btw_laag_bedrag: 0, btw_hoog_bedrag: 0 };
        expect(watMist(bon(geen), VANDAAG)).toMatchObject([{ id: 'geenbtw', nodig: false }]);
        expect(ids({ ...geen, btw_verlegd: 'buiten_eu' })).toEqual([]);
        expect(ids({ btw_verlegd: 'buiten_eu' })).toEqual(['verlegd']);
    });
    it('noemt datum, kostensoort, bestand, eigen naam en dubbel', () => {
        expect(ids({ datum: null })).toEqual(['datum']);
        expect(ids({ datum: '2027-01-21' })).toEqual(['toekomst']);
        expect(ids({ rgs_code: null })).toEqual(['rgs']);
        expect(ids({ ai_classify_status: 'twijfel', file_path: null, leverancier_id: null })).toEqual(['voorstel', 'bestand', 'koppel']);
        expect(ids({ winkel: 'proef & zoon' }, { eigenNaam: 'Proef&Zoon B.V.' })).toEqual(['eigen']);
        expect(ids({}, { andere: [bon({ id: 2, datum: '2026-11-05' })] })).toEqual(['dubbel']);
        expect(ids({}, { andere: [bon({ id: 2, datum: '2026-12-03' })] })).toEqual([]);
    });
});

describe('bevestigen', () => {
    it('laat een kloppende bon door en weigert de rest met een reden', () => {
        expect(keurInvoer(goed, VANDAAG)).toBeNull();
        expect(keurInvoer({ ...goed, totaal: 144, netto: 144, btw9: 0 }, VANDAAG)).toBeNull();
        expect(keurInvoer({ ...goed, datum: '2026-02-30' }, VANDAAG)).toMatch('datum');
        expect(keurInvoer({ ...goed, datum: '2026-12-28' }, VANDAAG)).toMatch('toekomst');
        expect(keurInvoer({ ...goed, rgs: '' }, VANDAAG)).toMatch('kostensoort');
        expect(keurInvoer({ ...goed, totaal: 100 }, VANDAAG)).toMatch('totaal');
        expect(keurInvoer({ ...goed, zakelijkPct: 101 }, VANDAAG)).toMatch('100');
        expect(keurInvoer({ ...goed, verlegd: 'binnen_eu' }, VANDAAG)).toMatch('verlegde');
        expect(keurInvoer({ ...goed, totaal: 109.05 }, VANDAAG)).toBeNull();
        expect(keurInvoer({ ...goed, totaal: 109.06 }, VANDAAG)).toMatch('totaal');
        expect(keurInvoer({ ...goed, datum: '2019-12-31' }, VANDAAG)).toMatch('2020');
        expect(keurInvoer(goed, VANDAAG, { maanden: ['2026-11'], kwartalen: [] })).toMatch('afgesloten');
        expect(keurInvoer(goed, VANDAAG, { maanden: [], kwartalen: ['2026-4'] })).toMatch('vastgezet');
    });
    it('privé geeft nooit btw terug', () => {
        expect(keurInvoer({ ...goed, rgs: 'WPriv' }, VANDAAG)).toMatch('privé');
        expect(keurInvoer({ ...goed, rgs: 'WPriv', zakelijkPct: 0 }, VANDAAG)).toBeNull();
    });
});

describe('per kwartaal', () => {
    it('zet zonder datum bovenaan, telt op slot apart en laat klare bonnen weg', () => {
        const g = perKwartaal([bon({ id: 1 }), bon({ id: 2, datum: '2026-10-01' }), bon({ id: 3, voorbelasting_bevestigd: true }), bon({ id: 4, datum: '2026-06-30', locked_at: 'x' }), bon({ id: 5, datum: null, voorbelasting_bevestigd: true })]);
        expect(g.map((x) => [x.sleutel, x.naam, x.open.map((b) => b.id), x.opSlot])).toEqual([['geen', 'Zonder datum', [5], 0], ['2026-4', 'Vierde kwartaal 2026', [2, 1], 0], ['2026-2', 'Tweede kwartaal 2026', [], 1]]);
    });
    it('een bevestigde bon zonder kostensoort is nog open', () => expect(isOpen(bon({ voorbelasting_bevestigd: true, rgs_code: null }))).toBe(true));
    it('en ook als er nog twijfel over is, want dan stopt het pakket', () => {
        expect(isOpen(bon({ voorbelasting_bevestigd: true, ai_classify_status: 'twijfel' }))).toBe(true);
        expect(isOpen(bon({ voorbelasting_bevestigd: true, ai_classify_status: 'auto_accepted' }))).toBe(false);
    });
});
