/** Onderdeel 3, blok A7: de toetsgevallen N16 t/m N21 van begin tot eind, met de getallen uit het toetsbestand. N22 staat in besluit.test.ts. */
import { describe, expect, it } from 'vitest';
import { MATHIJS, type Persoon } from './basis';
import { Afletterboek, Bankboek, letterAf, vergelijkPin } from './bank';
import { geldstand, Geldboek, telOmzet, verwachtKasgeld } from './dag';
import { controleerMaand, leesRitten, maakBtwconcept, Maandboek, type Maandcijfers, type Maandinvoer, type Pakket } from './maand';

const JAN: Persoon = { naam: 'Jan', rol: 'medewerker', ingewerkt: true };
const HOOFD = 'NL00EIGEN000000001', STORT = 'NL00EIGEN000000002';
const t = (bedrag: number, o: object = {}) => ({ datum: '2027-01-05', bedrag, tegenrekening: 'NL00TEST0000000001', omschrijving: 'zelfde', dedup_key: '', ...o });
const goed: Maandinvoer = { maand: '2026-12', uitzonderingen: [], verzendbakken: [{ apparaat: 'tablet 1', wachtend: 0 }], bank: { ingelezen: true, nietGekoppeld: [] }, geldverschillen: [], bonnenZonderCategorie: [], teControleren: [], rittenGaten: [] };
const dec = (btw: number, bonnen: number): Maandcijfers => ({ maand: '2026-12', omzet: [{ pct: 21, grondslagCents: 10000, btwCents: btw }], voorbelasting: [], inkoopExclCents: 0, kosten: [], bonnen, uitgeslotenDagen: [] });

describe('Toetsgevallen N16 t/m N21', () => {
    it('N16 Twee gelijke betalingen (BANK-01)', () => {
        const b = new Bankboek(), r = [t(-85, { bank_ref: 'T1' }), t(-85, { bank_ref: 'T2' })];
        expect(b.lees({ hash: 'a', rekening: HOOFD, regels: r, ongelezen: 0 }).nieuw).toBe(2);
        expect(b.lees({ hash: 'b', rekening: HOOFD, regels: r, ongelezen: 0 }).nieuw).toBe(0);
        expect(b.regels).toHaveLength(2);
        const z = new Bankboek(), zonder = [t(-85)];
        z.lees({ hash: 'a', rekening: HOOFD, regels: zonder, ongelezen: 0 });
        expect(z.lees({ hash: 'b', rekening: HOOFD, regels: zonder, ongelezen: 0 }).vragen).toHaveLength(1);
    });

    it('N17 Pin over twee dagen (BANK-03)', () => {
        const transacties = [{ id: '1', dag: '2027-01-08', cents: 32000, soort: 'verkoop' as const }, { id: '2', dag: '2027-01-09', cents: 18000, soort: 'verkoop' as const }, { id: '3', dag: '2027-01-09', cents: 2000, soort: 'terug' as const }];
        const afrekening = { id: 'A', dagen: ['2027-01-08', '2027-01-09'], kostenCents: 500 }, p = (bankCents: number, a: typeof afrekening | null = afrekening) => vergelijkPin({ veldenBevestigd: true, transacties, afrekening: a, bankCents });
        expect(p(47500)).toMatchObject({ verwachtCents: 47500, onverklaardCents: 0 });
        expect(p(47400)).toMatchObject({ onverklaardCents: -100 });
        expect(p(47500, null).stand).toBe('voorlopig');
    });

    it('N18 Contanten (DAG-02, DAG-52, DAG-53, BANK-02)', () => {
        const g = new Geldboek(), stap = (bij: Parameters<typeof geldstand>[0]['bijschrijvingen'] = []) => geldstand({ begin: { lade: 10000, kluis: 0 }, contantNettoCents: 82000, verplaatsingen: g.alles, bijschrijvingen: bij, vandaag: '2027-01-12', termijnDagen: 7 });
        const omzet = () => telOmzet([{ datum: '2027-01-09', btw_pct: 9, omzet: 752.29, btw: 67.71, referentie: 'toonbank 1', bron: 'toonbank' }], '2027-01-09').totaalCents;
        expect(omzet()).toBe(82000);
        g.leg({ sleutel: 'k', van: 'lade', naar: 'kluis', cents: 70000, reden: 'afromen naar de kluis', op: '2027-01-09', gaf: 'Jan', nam: 'Jan' }, JAN);
        const lade = () => verwachtKasgeld({ beginkasCents: 10000, contantVerkochtCents: 85000, contantTerugCents: 3000, verplaatsingen: g.alles });
        expect(lade()).toMatchObject({ cents: 22000 });
        expect(stap()).toMatchObject({ lade: 22000, kluis: 70000, onderweg: 0 });
        g.leg({ sleutel: 's', van: 'kluis', naar: 'bank', cents: 70000, reden: 'storten', op: '2027-01-11', gaf: 'Mathijs', nam: 'Mathijs' }, MATHIJS);
        expect(stap()).toMatchObject({ lade: 22000, kluis: 0, onderweg: 70000 });
        const b = new Bankboek(); b.lees({ hash: 'a', rekening: HOOFD, regels: [t(700, { omschrijving: 'storting V-0002', tegenrekening: undefined, bank_ref: 'S1' })], ongelezen: 0 });
        const [m] = letterAf({ regels: b.regels, documenten: [], verplaatsingen: g.alles, eigenRekeningen: [], interneMargeDagen: 3 }), k = new Afletterboek().bevestig(m, MATHIJS, '2027-01-12');
        expect(k).toMatchObject({ soort: 'storting', toewijzingen: [{ id: 'V-0002', cents: 70000 }] });
        expect(stap(k.toewijzingen.map((x) => ({ bankregelId: k.regelId, cents: x.cents, verplaatsingNr: x.id })))).toMatchObject({ lade: 22000, kluis: 0, onderweg: 0, verschillen: [] });
        expect(lade()).toMatchObject({ cents: 22000 });
        expect(omzet()).toBe(82000);
    });

    it('N19 Twee eigen rekeningen (BANK-02)', () => {
        const b = new Bankboek();
        b.lees({ hash: 'a', rekening: STORT, regels: [t(-700, { tegenrekening: HOOFD, bank_ref: 'X1' })], ongelezen: 0 });
        const kijk = () => letterAf({ regels: b.regels, documenten: [], verplaatsingen: [], eigenRekeningen: [HOOFD, STORT], interneMargeDagen: 3 });
        expect(kijk()).toMatchObject([{ soort: 'intern', status: 'open' }]);
        b.lees({ hash: 'b', rekening: HOOFD, regels: [t(700, { tegenrekening: STORT, bank_ref: 'X1', datum: '2027-01-06' })], ongelezen: 0 });
        const boek = new Afletterboek(); boek.bevestig(kijk()[0], MATHIJS, '2027-01-12');
        expect([...boek.koppelingen.values()].map((k) => [k.soort, k.tegenkant])).toEqual([['intern', 'B-0002'], ['intern', 'B-0001']]);
    });

    it('N20 Periodegrens (BANK-03, BANK-51, BANK-52)', () => {
        const pin = vergelijkPin({ veldenBevestigd: true, transacties: [{ id: '1', dag: '2026-12-31', cents: 10000, soort: 'verkoop' }], afrekening: { id: 'A', dagen: ['2026-12-31'], kostenCents: 100 }, bankCents: 9900 });
        expect(pin).toMatchObject({ onverklaardCents: 0, verkoopPerMaand: { '2026-12': 10000 } });
        const m = new Maandboek(); m.sluit(dec(2100, 31), controleerMaand(goed), { door: MATHIJS, op: '2027-01-04' });
        const btw = (c: Maandcijfers) => maakBtwconcept(2026, 4, { '2026-10': { cijfers: { ...dec(0, 0), maand: '2026-10' }, gesloten: true, versie: 1 }, '2026-11': { cijfers: { ...dec(0, 0), maand: '2026-11' }, gesloten: true, versie: 1 }, '2026-12': { cijfers: c, gesloten: m.isDicht('2026-12'), versie: m.stand('2026-12')!.versie } });
        m.kast.leg('btw', '2026-K4', btw(dec(2100, 31)), '2027-01-04');
        expect(m.laat({ id: 'dec-bon', maand: '2026-12', cents: 1210, bron: 'bon van tablet 2' }, dec(2310, 32), '2027-01-08')).toMatchObject({ stand: 'controle nodig' });
        m.kast.leg('btw', '2026-K4', btw(dec(2310, 32)), '2027-01-08');
        expect(m.kast.versies<{ voorlopig: boolean; saldoCents: number }>('btw', '2026-K4').map((s) => [s.versie, s.inhoud.voorlopig, s.inhoud.saldoCents])).toEqual([[1, false, 2100], [2, true, 2310]]);
        expect(m.kast.versies<Pakket>('pakket', '2026-12')[1].inhoud.correcties[0]).toContain('dec-bon');
        expect(m.sluit(dec(2310, 32), controleerMaand(goed), { door: MATHIJS, op: '2027-01-09' }).stand).toBe('gesloten');
    });

    it('N21 Ritten (GELD-53)', () => {
        const r = leesRitten('2027-01', { activiteiten: [{ id: 'winkel', datum: '2027-01-09', plek: 'eigen winkel' }, { id: 'catering', datum: '2027-01-09', plek: 'elders' }], ritten: [], diensten: [] });
        expect(r.gaten.map((g) => g.id)).toEqual(['catering']);
        expect(r).toMatchObject({ km: { bekend: 0, ritten: 0 }, uren: { diensten: 0 } });
        const c = controleerMaand({ ...goed, maand: '2027-01', rittenGaten: r.gaten.map((g) => `${g.soort}: ${g.id}`) });
        expect(c.punten.filter((p) => p.stand !== 'goed')).toEqual([{ punt: 'ritten en uren', stand: 'open', details: ['rit ontbreekt: catering'] }]);
    });
});
