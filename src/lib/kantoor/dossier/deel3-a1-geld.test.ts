/** Onderdeel 3, blok A1 t/m A3: DAG, BANK, GELD, CREDIT, KADO. Per kaart: slaagt en faalt. Alles is verzonnen. */
import { describe, expect, it } from 'vitest';
import type { Modus } from '../poortwachterServer';
import { toonbankRegels, webshopRegels } from '../../btwAangifteBronnen';
import { MATHIJS, VEILIGE_KEUZES, type Persoon } from './basis';
import { Afletterboek, Bankboek, Boekhoudproef, boekopdracht, leesBestand, letterAf, vergelijkPin, type Afschrift, type Bankregel } from './bank';
import type { Claim } from './claim';
import { Dagstaatboek, geldstand, Geldboek, kasscherm, kostenUitGeldboek, maakDagstaat, telKas, telOmzet, vergelijkDag, verwachtKasgeld, verzamelDag, type Kassabon, type Dagwijziging } from './dag';
import { beoordeelPost, controleerRetour, geschil, Kadoboek, kadosaldo, kadoverplichting, koppelCredit, Postenboek, rekenCredit, sluitClaim, vervalkalender, zoekBetaling, type Inkoopfactuur, type Post } from './posten';
import { leesTerug, voerUit, type Akkoord } from './uitvoer';
import { retouropdracht, Voorraadlogboek } from './voorraad';

const echt = { modi: new Map<string, Modus>([['geld', 'echt']]), soort: 'geld' }, schaduw = { modi: new Map<string, Modus>(), soort: 'geld' };
const JAN: Persoon = { naam: 'Jan', rol: 'medewerker', ingewerkt: true };
const DAG = '2027-01-09';
const bon = (id: string, cents: number, o: Partial<Kassabon> = {}): Kassabon => ({ id, dag: DAG, test: false, soort: cents < 0 ? 'tegenbon' : 'verkoop', status: 'afgerond', totaal_cents: cents, omzet_incl_cents: cents, btw: { 21: { incl_cents: cents, btw_cents: Math.round(cents * 21 / 121) } }, statiegeld_cents: 0, order_rest_cents: 0, korting_cents: 0, afronding_cents: 0, pin_cents: cents, contant_cents: 0, ...o });
const leeg = [{ apparaat: 'tablet 1', wachtend: 0 }];

describe('DAG-01 Dagverzamelaar', () => {
    it('slaagt: 40 bonnen en 1 tegenbon = de som min de tegenbon', () => {
        const d = verzamelDag({ dag: DAG, verzendbakken: leeg, bonnen: [...Array.from({ length: 40 }, (_, i) => bon(`b${i}`, 1000)), bon('t1', -495)] });
        expect(d).toMatchObject({ stand: 'definitief', totalen: { omzet_incl_cents: 39505, aantal_bonnen: 40, aantal_tegenbonnen: 1, pin_cents: 39505 } });
    });
    it('slaagt: testbon, andere dag, dubbele bon en uitgesloten dag tellen niet', () => {
        const d = verzamelDag({ dag: DAG, verzendbakken: leeg, bonnen: [bon('a', 100), bon('a', 100), bon('t', 900, { test: true }), bon('x', 700, { dag: '2027-01-08' })] });
        expect(d.totalen.omzet_incl_cents).toBe(100);
        expect(d.buiten.map((b) => b.reden).sort()).toEqual(['stond er al', 'testbon']);
        expect(verzamelDag({ dag: DAG, uitgeslotenDagen: [DAG], verzendbakken: leeg, bonnen: [bon('a', 100)] }).totalen.omzet_incl_cents).toBe(0);
    });
    it('faalt: bonnen in de verzendbak, of een bak die niet te lezen is = voorlopig', () => {
        expect(verzamelDag({ dag: DAG, bonnen: [], verzendbakken: [{ apparaat: 'tablet 1', wachtend: 2 }] })).toMatchObject({ stand: 'voorlopig', waarom: ['tablet 1: 2 bonnen in de verzendbak'] });
        expect(verzamelDag({ dag: DAG, bonnen: [], verzendbakken: [{ apparaat: 'tablet 1', wachtend: null }] }).stand).toBe('voorlopig');
        expect(verzamelDag({ dag: DAG, bonnen: [], verzendbakken: [] }).stand).toBe('voorlopig');
    });
});

const naarKluis = (b: Geldboek, cents = 70000, wie = JAN) => b.leg({ sleutel: 'k1', van: 'lade', naar: 'kluis', cents, reden: 'afromen naar de kluis', op: DAG, gaf: 'Jan', nam: 'Jan' }, wie);

describe('DAG-02 Kasrekenaar', () => {
    it('slaagt: 100 + 850 - 30 - 700 naar de kluis = 220', () => {
        const g = new Geldboek(); naarKluis(g);
        const v = verwachtKasgeld({ beginkasCents: 10000, contantVerkochtCents: 85000, contantTerugCents: 3000, verplaatsingen: g.alles });
        expect(v).toMatchObject({ cents: 22000 });
        expect('posten' in v && v.posten.map((p) => p.cents)).toEqual([10000, 85000, -3000, -70000]);
    });
    it('faalt: onbekende beginkas geeft geen verwachting en geen nul', () => expect(verwachtKasgeld({ beginkasCents: null, contantVerkochtCents: 1, contantTerugCents: 0, verplaatsingen: [] })).toEqual({ wacht: 'beginkas' }));
});

describe('DAG-03 Kasteller', () => {
    it('slaagt: 18500 staat vast met naam en tijd, ook per coupure', () => {
        expect(telKas({ totaalCents: 18500 }, 'Jan', '18:05')).toEqual({ cents: 18500, door: 'Jan', op: '18:05' });
        expect(telKas({ coupures: { 5000: 3, 2000: 1, 500: 3 } }, 'Jan', '18:05')).toMatchObject({ cents: 18500 });
        expect(() => telKas({ coupures: { 300: 1 } }, 'Jan', '18:05')).toThrow();
    });
    it('slaagt: de verwachting komt pas na het tellen in beeld', () => {
        expect(kasscherm(18550, null)).toEqual({ verwacht: null, verschil: null, redenNodig: false });
        expect(kasscherm(18550, telKas({ totaalCents: 18500 }, 'Jan', '18:05'))).toEqual({ verwacht: 18550, verschil: -50, redenNodig: true });
    });
    it('faalt: weet ik niet laat de dag open', () => expect(telKas({ weetIkNiet: true }, 'Jan', '18:05')).toHaveProperty('open', true));
});

describe('DAG-04 Dagvergelijker', () => {
    const b = { geteldCents: 18500, verwachtCents: 18550, pinKassaCents: 64000, pinAutomaatCents: 64000, verzendbakken: leeg };
    it('slaagt: min 50 cent kasverschil, pinverschil 0', () => expect(vergelijkDag(b)).toEqual({ kasverschil: -50, pinverschil: 0, inVerzendbak: 0, onbekend: [] }));
    it('faalt: zonder pinrapport is het pinverschil onbekend, niet nul', () => expect(vergelijkDag({ ...b, pinAutomaatCents: null })).toMatchObject({ pinverschil: null, onbekend: ['pinverschil'] }));
});

describe('DAG-05 Dagafsluiter', () => {
    const verschillen = vergelijkDag({ geteldCents: 18500, verwachtCents: 18550, pinKassaCents: 64000, pinAutomaatCents: 64000, verzendbakken: leeg });
    const maak = (telling: ReturnType<typeof telKas> | null, reden: string | null) => maakDagstaat({ dag: DAG, telling, verschillen, reden, omzetCents: 72055, bonIds: ['a'] });
    const akkoord: Akkoord = { besluitId: 'b1', actie: 'sluit dag', bestemming: 'dagstaat', versie: 1, door: 'mathijs' };
    const opdracht = (w: Dagwijziging) => ({ sleutel: `dag:${DAG}`, actie: 'sluit dag', bestemming: 'dagstaat', versie: 1, wijziging: w });
    it('slaagt: vastgelegd met het verschil in beeld; een late bon maakt hem aangevuld', () => {
        const w = maak(telKas({ totaalCents: 18500 }, 'Jan', '18:05'), 'wisselgeld') as Dagwijziging, boek = new Dagstaatboek();
        expect(voerUit(opdracht(w), akkoord, boek, schaduw).status).toBe('schaduw');
        expect(boek.versies).toHaveLength(0);
        expect(voerUit(opdracht(w), akkoord, boek, echt)).toMatchObject({ status: 'uitgevoerd', bestond: false });
        expect(voerUit(opdracht(w), akkoord, boek, echt)).toMatchObject({ status: 'uitgevoerd', bestond: true });
        expect(leesTerug(`dag:${DAG}`, boek, (s) => s?.verschillen.kasverschil === -50)).toMatchObject({ status: 'bevestigd' });
        expect(boek.vulAan(DAG, [{ id: 'a', cents: 1 }, { id: 'laat', cents: 495 }])).toMatchObject({ versie: 2, stand: 'aangevuld', omzetCents: 72550 });
        expect(boek.vulAan(DAG, [{ id: 'laat', cents: 495 }])).toBeNull();
        expect(boek.van(DAG)[0]).toMatchObject({ versie: 1, omzetCents: 72055 });
    });
    it('faalt: zonder telling, of met een verschil zonder reden, gaat de dag niet dicht', () => {
        expect(maak(null, 'x')).toEqual({ wacht: 'telling' });
        expect(maak(telKas({ weetIkNiet: true }, 'Jan', '18:05'), 'x')).toEqual({ wacht: 'telling' });
        expect(maak(telKas({ totaalCents: 18500 }, 'Jan', '18:05'), ' ')).toEqual({ wacht: 'reden van het verschil' });
    });
});

describe('DAG-51 Omzetteller', () => {
    const order = { id: 1, nummer: 'HB-TEST-1', status: 'opgehaald', totaal_cents: 7980, betaald_cents: 5000, betaald_at: `${DAG}T10:00:00Z`, rest_betaald_at: `${DAG}T15:00:00Z`, leverkosten_cents: 0 };
    const online = webshopRegels(order, [{ order_id: 1, bedrag_cents: 7980, btw_cents: 659, btw_pct: 9 }], 21, DAG, DAG);
    /* De rest staat ook op een kassabon, als ontvangst: daar zit geen btw-regel op. */
    const kassa = [...toonbankRegels({ bonnummer: 7, soort: 'verkoop', status: 'afgerond', bedrijfsdag: DAG, btw: { 21: { incl_cents: 72055, btw_cents: 12505 } } }), ...toonbankRegels({ bonnummer: 8, soort: 'verkoop', status: 'afgerond', bedrijfsdag: DAG, btw: {} })];
    it('slaagt: een order met een rest aan de kassa telt één keer, bij online', () => expect(telOmzet([...kassa, ...online], DAG)).toMatchObject({ perKanaal: { kassa: 72055, online: 7980 }, totaalCents: 80035 }));
    it('faalt: een testbon telt niet, en dezelfde regel niet dubbel', () => {
        const test = toonbankRegels({ bonnummer: 9, soort: 'verkoop', status: 'afgerond', bedrijfsdag: DAG, btw: { 21: { incl_cents: 100, btw_cents: 17 } } });
        expect(telOmzet([...kassa, ...kassa, ...test], DAG, ['toonbank 9'])).toMatchObject({ totaalCents: 72055 });
    });
});

describe('DAG-52 Geld verplaatsen vastleggen', () => {
    it('slaagt: dezelfde 700 is per stap op één plek, en er komt geen omzet of kosten bij', () => {
        const g = new Geldboek(), v1 = naarKluis(g);
        expect(naarKluis(g)).toBe(v1);
        const stand = () => geldstand({ begin: { lade: 95000, kluis: 0 }, contantNettoCents: 0, verplaatsingen: g.alles, bijschrijvingen: [], vandaag: DAG, termijnDagen: 7 });
        expect(stand()).toMatchObject({ lade: 25000, kluis: 70000, onderweg: 0 });
        const v2 = g.leg({ sleutel: 's1', van: 'kluis', naar: 'bank', cents: 70000, reden: 'storten', op: DAG, gaf: 'Mathijs', nam: 'Mathijs' }, MATHIJS);
        expect(v2).toMatchObject({ nr: 'V-0002', naar: 'onderweg' });
        expect(stand()).toMatchObject({ lade: 25000, kluis: 0, onderweg: 70000 });
        expect(kostenUitGeldboek(g.alles)).toBe(0);
    });
    it('faalt: zonder bedrag, reden, gever of ontvanger wordt er niets opgeslagen', () => {
        const g = new Geldboek(), b = { sleutel: 'x', van: 'lade' as const, naar: 'kluis' as const, cents: 100, reden: 'afromen naar de kluis', op: DAG, gaf: 'Jan', nam: 'Jan' };
        for (const fout of [{ cents: null }, { cents: 0 }, { cents: -5 }, { reden: null }, { reden: 'zomaar' }, { gaf: '' }, { nam: null }]) expect(() => g.leg({ ...b, ...fout }, MATHIJS)).toThrow();
        expect(() => g.leg({ ...b, naar: 'buiten', reden: 'uitgave met bon' }, MATHIJS)).toThrow('bon');
        expect(g.alles).toHaveLength(0);
    });
    it('faalt (B12): een medewerker mag alleen van de lade naar de kluis, en pas na inwerken; dat is instelbaar', () => {
        const prive = { sleutel: 'p', van: 'lade' as const, naar: 'buiten' as const, cents: 100, reden: 'privé', op: DAG, gaf: 'Jan' };
        expect(() => new Geldboek().leg(prive, JAN)).toThrow('Mathijs');
        expect(new Geldboek().leg(prive, MATHIJS).cents).toBe(100);
        expect(() => naarKluis(new Geldboek(), 100, { ...JAN, ingewerkt: false })).toThrow('inwerken');
        expect(() => naarKluis(new Geldboek({ ...VEILIGE_KEUZES, medewerkerMagVerplaatsen: [] }))).toThrow('Mathijs');
    });
    it('faalt: hetzelfde nummer met een ander bedrag, of twee keer terugdraaien', () => {
        const g = new Geldboek(); naarKluis(g);
        expect(() => naarKluis(g, 100)).toThrow('bestaat al');
        expect(g.draaiTerug('V-0001', MATHIJS, DAG)).toMatchObject({ van: 'kluis', naar: 'lade', draaitTerug: 'V-0001' });
        expect(g.draaiTerug('V-0001', MATHIJS, DAG).nr).toBe('V-0002');
        expect(g.alles).toHaveLength(2);
    });
});

describe('DAG-53 Geldstand per plek', () => {
    const g = new Geldboek(); g.leg({ sleutel: 's', van: 'kluis', naar: 'onderweg', cents: 70000, reden: 'storten', op: '2027-01-02', gaf: 'M', nam: 'M' }, MATHIJS);
    const met = (cents: number | null, termijnDagen: number | null = 5) => geldstand({ begin: { lade: 0, kluis: 70000 }, contantNettoCents: 0, verplaatsingen: g.alles, bijschrijvingen: cents === null ? [] : [{ bankregelId: 'B-1', cents, verplaatsingNr: 'V-0001' }, { bankregelId: 'B-1', cents, verplaatsingNr: 'V-0001' }], vandaag: DAG, termijnDagen });
    it('slaagt: 700 bijgeschreven maakt onderweg 0 en raakt de lade niet', () => expect(met(70000)).toEqual({ lade: 0, kluis: 0, onderweg: 0, verschillen: [], meldingen: [] }));
    it('slaagt: te lang onderweg geeft een melding; zonder termijn staat dat erbij', () => {
        expect(met(null).meldingen).toEqual(['V-0001 is al 7 dagen onderweg']);
        expect(met(null, null).meldingen[0]).toContain('geen termijn');
        expect(met(null, 7).meldingen).toEqual([]);
    });
    it('faalt: 690 bij 700 laat 10 open; een onbekend begin is geen nul', () => {
        expect(met(69000)).toMatchObject({ onderweg: 1000, verschillen: [{ nr: 'V-0001', cents: 1000 }] });
        expect(geldstand({ begin: { lade: null, kluis: null }, contantNettoCents: 500, verplaatsingen: [], bijschrijvingen: [], vandaag: DAG, termijnDagen: 5 })).toMatchObject({ lade: null, kluis: null });
    });
});

const tx = (bedrag: number, o: object = {}) => ({ datum: '2027-01-05', bedrag, tegenrekening: 'NL00TEST0000000001', omschrijving: 'betaling', dedup_key: '', ...o });
const afschrift = (hash: string, regels: Afschrift['regels'], rekening = 'NL00EIGEN000000001'): Afschrift => ({ hash, rekening, regels, ongelezen: 0 });

describe('BANK-01 Banklezer', () => {
    it('slaagt: twee gelijke betalingen met eigen nummer blijven er twee, ook bij opnieuw inlezen', () => {
        const b = new Bankboek(), r = [tx(-85, { bank_ref: 'T1' }), tx(-85, { bank_ref: 'T2' })];
        expect(b.lees(afschrift('h1', r))).toMatchObject({ nieuw: 2 });
        expect(b.lees(afschrift('h1', r))).toMatchObject({ nieuw: 0 });
        expect(b.lees(afschrift('h2', [...r, tx(-10, { bank_ref: 'T3' })]))).toMatchObject({ nieuw: 1, overgeslagen: 2 });
        expect(b.regels.every((x) => x.status === 'uniek')).toBe(true);
    });
    it('slaagt: zonder nummer zijn twee gelijke regels in één bestand twee betalingen', () => { const b = new Bankboek(); expect(b.lees(afschrift('h1', [tx(-85), tx(-85)]))).toEqual({ nieuw: 2, overgeslagen: 0, vragen: [] }); });
    it('faalt: zonder nummer en met overlap blijven beide staan, met een vraag', () => {
        const b = new Bankboek(); b.lees(afschrift('h1', [tx(-85)]));
        expect(b.lees(afschrift('h2', [tx(-85), tx(-12)])).vragen).toHaveLength(1);
        expect(b.regels.map((r) => r.status)).toEqual(['mogelijk_dubbel', 'mogelijk_dubbel', 'uniek']);
        expect(() => b.beslis('B-0002', 'dubbel', JAN)).toThrow();
        b.beslis('B-0002', 'dubbel', MATHIJS);
        expect(b.regels.map((r) => [r.id, r.status])).toEqual([['B-0001', 'uniek'], ['B-0003', 'uniek']]);
    });
    it('faalt: hetzelfde nummer met een ander bedrag is niet te vertrouwen', () => { const b = new Bankboek(); b.lees(afschrift('h1', [tx(-85, { bank_ref: 'T1' })])); expect(b.lees(afschrift('h2', [tx(-90, { bank_ref: 'T1' })])).vragen).toHaveLength(1); });
    it('slaagt: leest een echt bestandsformaat, met de eigen rekening en wat niet gelezen is', () => {
        const mt = ':20:TEST\n:25:NL00EIGEN000000001EUR\n:61:2701050105D85,00NTRFNONREF\n:86:/REMI/F-TEST-001/\n:61:2701050105RD10,00NTRFNONREF\n:86:storno\n';
        expect(leesBestand(mt, 'h')).toMatchObject({ rekening: 'NL00EIGEN000000001', regels: [{ bedrag: -85 }], ongelezen: 1 });
        const camt = '<Document><BkToCstmrStmt><Stmt><Acct><Id><IBAN>NL00EIGEN000000001</IBAN></Id></Acct><Ntry><NtryRef>T1</NtryRef><Amt Ccy="EUR">85.00</Amt><CdtDbtInd>DBIT</CdtDbtInd><BookgDt><Dt>2027-01-05</Dt></BookgDt></Ntry></Stmt></BkToCstmrStmt></Document>';
        expect(leesBestand(camt, 'h')).toMatchObject({ rekening: 'NL00EIGEN000000001', regels: [{ bedrag: -85, bank_ref: 'T1' }], ongelezen: 0 });
        expect(leesBestand(':61:2701050105D85,00NTRF\n', 'h')).toEqual({ wacht: 'eigen rekeningnummer' });
    });
});

const regel = (id: string, cents: number, omschrijving: string, o: Partial<Bankregel> = {}): Bankregel => ({ id, rekening: 'NL00EIGEN000000001', datum: '2027-01-05', cents, tegenrekening: null, naam: null, omschrijving, nummer: id, bestand: 'h', status: 'uniek', lijktOp: [], ...o });
const af = (regels: Bankregel[], documenten: Parameters<typeof letterAf>[0]['documenten'] = [], o: Partial<Parameters<typeof letterAf>[0]> = {}) => letterAf({ regels, documenten, verplaatsingen: [], eigenRekeningen: ['NL00EIGEN000000002'], interneMargeDagen: 3, ...o });
const A = 'NL00EIGEN000000001', B = 'NL00EIGEN000000002';

describe('BANK-01 randen', () => {
    it('slaagt: gelijke betalingen met een ander nummer in een volgend bestand zijn gewoon nieuw', () => { const b = new Bankboek(); b.lees(afschrift('h1', [tx(-85, { bank_ref: 'T1' })])); expect(b.lees(afschrift('h2', [tx(-85, { bank_ref: 'T2' })]))).toEqual({ nieuw: 1, overgeslagen: 0, vragen: [] }); });
    it('faalt: hetzelfde nummer twee keer in één bestand verdwijnt niet stil', () => { const b = new Bankboek(); expect(b.lees(afschrift('h1', [tx(-85, { bank_ref: 'T1' }), tx(-85, { bank_ref: 'T1' })]))).toMatchObject({ nieuw: 2, vragen: [expect.any(String)] }); });
});

describe('BANK-02 Afletteraar', () => {
    it('slaagt: 700 af en 700 bij op eigen rekeningen is één interne overboeking, geen omzet', () => {
        const m = af([regel('1', -70000, 'over', { tegenrekening: B }), regel('2', 70000, 'over', { rekening: B, tegenrekening: A })]);
        expect(m).toMatchObject([{ soort: 'intern', tegenkant: '2', nietToegewezenCents: 0, status: 'voorstel' }, { soort: 'intern', tegenkant: '1' }]);
        const boek = new Afletterboek(); boek.bevestig(m[0], MATHIJS, DAG); boek.bevestig(m[1], MATHIJS, DAG);
        expect([...boek.koppelingen.values()].every((k) => k.soort === 'intern' && !k.toewijzingen.length)).toBe(true);
        expect(boek.koppelingen.size).toBe(2);
    });
    it('faalt: ontbreekt één kant, dan blijft de controle open', () => {
        const [m] = af([regel('1', -70000, 'over', { tegenrekening: B })]);
        expect(m).toMatchObject({ soort: 'intern', status: 'open', nietToegewezenCents: 70000 });
        expect(() => new Afletterboek().bevestig(m, MATHIJS, DAG)).toThrow('andere kant');
    });
    const f1 = { id: 'f1', nummer: 'F-TEST-001', openCents: 15101, richting: 'uit' as const }, f2 = { id: 'f2', nummer: 'F-TEST-002', openCents: 5000, richting: 'uit' as const };
    it('slaagt: deelbetaling, één betaling voor twee facturen, en wat overblijft is te zien', () => {
        expect(af([regel('1', -10000, 'F-TEST-001'), regel('2', -5101, 'rest f-test-001')], [f1])).toMatchObject([{ toewijzingen: [{ id: 'f1', cents: 10000 }], nietToegewezenCents: 0 }, { toewijzingen: [{ cents: 5101 }] }]);
        expect(af([regel('1', -20101, 'F-TEST-001 F-TEST-002')], [f1, f2])[0].toewijzingen.map((t) => t.cents)).toEqual([15101, 5000]);
        expect(af([regel('1', -16000, 'F-TEST-001')], [f1])[0]).toMatchObject({ nietToegewezenCents: 899 });
        expect(af([regel('1', -16000, 'F-TEST-001 F-TEST-002')], [f1, f2])[0]).toMatchObject({ status: 'open', nietToegewezenCents: 16000 });
    });
    it('faalt: samen nooit meer dan er op de factuur openstaat, en een mogelijk dubbele regel wacht', () => {
        expect(af([regel('1', -10000, 'F-TEST-001'), regel('2', -10000, 'F-TEST-001')], [f1])[1]).toMatchObject({ toewijzingen: [{ cents: 5101 }], nietToegewezenCents: 4899 });
        expect(af([regel('1', -15101, 'F-TEST-001', { status: 'mogelijk_dubbel' })], [f1])[0]).toMatchObject({ status: 'open', toewijzingen: [] });
    });
    it('faalt: alleen een gelijk bedrag, of een nummer als stuk van een langer nummer, koppelt niet', () => {
        expect(af([regel('1', -15101, 'boodschappen')], [f1])[0]).toMatchObject({ soort: 'onbekend', status: 'open', toewijzingen: [] });
        expect(af([regel('1', -15101, 'F-TEST-0012')], [f1])[0].toewijzingen).toEqual([]);
        expect(() => new Afletterboek().bevestig(af([regel('1', -15101, 'F-TEST-001')], [f1])[0], JAN, DAG)).toThrow('Mathijs');
    });
    it('slaagt: een storting hoort bij het geld onderweg', () => {
        const g = new Geldboek(); g.leg({ sleutel: 's', van: 'kluis', naar: 'bank', cents: 70000, reden: 'storten', op: DAG, gaf: 'M', nam: 'M' }, MATHIJS);
        expect(af([regel('1', 69000, 'STORTING automaat')], [], { verplaatsingen: g.alles })[0]).toMatchObject({ soort: 'storting', toewijzingen: [{ id: 'V-0001', cents: 69000 }], vraag: 'verschil met V-0001' });
    });
});

describe('BANK-03 Pinvergelijker', () => {
    const t = [{ id: 'p1', dag: '2027-01-08', cents: 32000, soort: 'verkoop' as const }, { id: 'p2', dag: DAG, cents: 18000, soort: 'verkoop' as const }, { id: 'p3', dag: DAG, cents: 2000, soort: 'terug' as const }];
    const a = { id: 'a1', dagen: ['2027-01-08', DAG], kostenCents: 500 };
    it('slaagt: 320 + 180 - 20 - 5 = 475; bij 474 blijft 1 onverklaard', () => {
        expect(vergelijkPin({ veldenBevestigd: true, transacties: [...t, t[0]], afrekening: a, bankCents: 47500 })).toMatchObject({ verwachtCents: 47500, onverklaardCents: 0 });
        expect(vergelijkPin({ veldenBevestigd: true, transacties: t, afrekening: a, bankCents: 47400 })).toMatchObject({ verwachtCents: 47500, onverklaardCents: -100 });
    });
    it('slaagt: een rest op een webshoporder is geen tweede verkoop', () => expect(vergelijkPin({ veldenBevestigd: true, transacties: [...t, { id: 'p4', dag: DAG, cents: 2980, soort: 'verkoop', orderId: 'HB-TEST-1' }], afrekening: a, bankCents: 50480 })).toMatchObject({ onverklaardCents: 0, verkoopPerMaand: { '2027-01': 48000 }, ontvangstOpOrders: [{ orderId: 'HB-TEST-1', cents: 2980 }] }));
    it('faalt: zonder afrekening of kosten voorlopig, en zonder bevestigde velden start hij niet', () => {
        expect(vergelijkPin({ veldenBevestigd: true, transacties: t, afrekening: null, bankCents: 47500 })).toMatchObject({ stand: 'voorlopig', onverklaardCents: null });
        expect(vergelijkPin({ veldenBevestigd: true, transacties: t, afrekening: { ...a, kostenCents: null }, bankCents: 47500 }).stand).toBe('voorlopig');
        expect(vergelijkPin({ veldenBevestigd: false, transacties: t, afrekening: a, bankCents: 47500 }).stand).toBe('niet_gestart');
    });
});

describe('BANK-05 Boekhoudkoppelaar', () => {
    const k = { regelId: '1', soort: 'document' as const, toewijzingen: [], tegenkant: null, door: 'Mathijs', op: DAG }, akkoord: Akkoord = { besluitId: 'b', actie: 'boek', bestemming: 'boekhouding', versie: 1, door: 'mathijs' };
    it('slaagt: één boeking met referentie', () => expect(voerUit(boekopdracht(k), akkoord, new Boekhoudproef(), echt)).toMatchObject({ status: 'uitgevoerd', bewijs: { na: { referentie: 'BK-0001' } } }));
    it('faalt: dezelfde koppeling opnieuw geeft geen tweede; in schaduw gebeurt er niets', () => {
        const p = new Boekhoudproef(); voerUit(boekopdracht(k), akkoord, p, echt);
        expect(voerUit(boekopdracht(k), akkoord, p, echt)).toMatchObject({ bestond: true });
        expect(p.boekingen).toHaveLength(1);
        const s = new Boekhoudproef(); voerUit(boekopdracht(k), akkoord, s, schaduw);
        expect(s.boekingen).toHaveLength(0);
    });
});

const factuur = (o: Partial<Inkoopfactuur> = {}): Inkoopfactuur => ({ id: 'f1', nummer: 'F-TEST-001', leverancierId: 'l1', datum: '2027-01-04', totaalInclCents: 15101, iban: 'NL00 BANK 0000 0000 01', gecontroleerd: true, ...o });
const post = (o: Partial<Inkoopfactuur> = {}, termijn: number | null = 14) => new Postenboek().voegToe(factuur(o), termijn) as Post;
const claim = (open: number): Claim => ({ id: 'c1', dossierId: 'd1', aantal: 2, open, keuze: 'credit', geopendOp: DAG, verwerkt: [] });

describe('GELD-01 Verplichtingenbeheerder', () => {
    it('slaagt: één conceptpost met vervaldatum, ook bij opnieuw aanbieden', () => { const b = new Postenboek(); b.voegToe(factuur(), 14); expect(b.voegToe(factuur({ nummer: 'f-test-001' }), 14)).toMatchObject({ vervaldatum: '2027-01-18', status: 'concept' }); expect(b.posten).toHaveLength(1); });
    it('faalt: zonder termijn is de vervaldatum leeg met een vraag; ongecontroleerd komt er niets', () => {
        expect(post({}, null)).toMatchObject({ vervaldatum: null, vraag: expect.stringContaining('termijn') });
        expect(new Postenboek().voegToe(factuur({ gecontroleerd: false }), 14)).toEqual({ wacht: 'gecontroleerde factuur' });
    });
});
describe('GELD-02 Betaalbewijszoeker', () => {
    it('slaagt: pin op de bon, of het nummer op de bank, is bewijs', () => {
        expect(zoekBetaling(post(), { bon: { id: 'bon1', betaalregel: 'PIN 151,01' }, bankregels: [] })).toMatchObject({ status: 'mogelijk_betaald', bewijs: [{ soort: 'bon' }] });
        expect(zoekBetaling(post(), { bankregels: [regel('1', -15101, 'betaling F-TEST-001')] }).bewijs[0].soort).toBe('bankregel');
    });
    it('faalt: alleen een gelijk bedrag koppelt niets', () => {
        expect(zoekBetaling(post(), { bankregels: [regel('1', -15101, 'iets anders')] })).toEqual({ status: 'geen_bewijs', bewijs: [], alleenBedrag: ['1'] });
        expect(zoekBetaling(post(), { bon: { id: 'b', betaalregel: 'nog te betalen' }, bankregels: [] }).status).toBe('geen_bewijs');
    });
});
describe('GELD-03 Geschilbewaker', () => {
    it('slaagt: 2 flessen van 260 is 520 betwist, de rest niet', () => expect(geschil({ totaalExclCents: 12480, claims: [{ claim: claim(2), stukprijsCents: 260 }] })).toEqual({ status: 'betwist', betwistExclCents: 520, onbetwistExclCents: 11960 }));
    it('faalt: gesloten claim geeft geen geschil; onbekende prijs is geen nul', () => {
        expect(geschil({ totaalExclCents: 12480, claims: [{ claim: claim(0), stukprijsCents: 260 }] }).status).toBeNull();
        expect(geschil({ totaalExclCents: 12480, claims: [{ claim: claim(2), stukprijsCents: null }] }).betwistExclCents).toBeNull();
    });
});
describe('GELD-04 Termijnbewaker', () => {
    it('slaagt: op vervaldatum, de betwiste apart', () => {
        const p = [post({ nummer: 'c' }, 30), post({ nummer: 'a' }, 6), { ...post({ nummer: 'b' }, 5), blokkade: 'betwist' }, post({ nummer: 'd' }, 1)], k = vervalkalender(p, DAG);
        expect([k.teLaat, k.dezeWeek, k.later, k.apart].map((x) => x.map((y) => y.factuur.nummer))).toEqual([['d'], ['a'], ['c'], ['b']]);
    });
    it('faalt: zonder vervaldatum staat hij onder datum onbekend', () => expect(vervalkalender([post({}, null)], DAG).datumOnbekend).toHaveLength(1));
});
describe('GELD-05 Betaalcontroleur', () => {
    const b = { keuze: 'betaald' as const, door: MATHIJS, datum: DAG, bekendIban: 'nl00bank0000000001' };
    it('slaagt: betaald sluit de post met naam en datum', () => expect(beoordeelPost(post(), b)).toMatchObject({ status: 'gesloten', gesloten: { door: 'Mathijs', op: DAG } }));
    it('faalt: ander of onbekend rekeningnummer kan niet met één tik dicht', () => {
        expect(beoordeelPost(post(), { ...b, bekendIban: 'NL00BANK0000000099' })).toHaveProperty('nietDicht');
        expect(beoordeelPost(post(), { ...b, bekendIban: null })).toEqual({ nietDicht: expect.stringContaining('nog geen rekeningnummer') });
        expect(beoordeelPost(post(), { ...b, bekendIban: null, ibanNagevraagd: { hoe: 'gebeld', op: DAG } })).toMatchObject({ status: 'gesloten' });
        expect(beoordeelPost(post(), { ...b, door: JAN })).toHaveProperty('nietDicht');
    });
});

const cn = { nummer: 'C-TEST-001', leverancierId: 'l1', verwijstNaar: 'F-TEST-001', regels: [{ product: 'Schoonoorder Blond', aantal: 2, eenheid: 'fles', cents: -520 }] };
const bf = [{ id: 'f1', nummer: 'f-test-001', leverancierId: 'l1', regels: [{ nr: 1, product: 'schoonoorder blond', eenheid: 'fles', cents: 12480 }] }];
describe('CREDIT-01 Creditzoeker', () => {
    it('slaagt: de regels zijn gekoppeld aan F-TEST-001 en de claim', () => expect(koppelCredit(cn, bf, [{ factuurId: 'f1', product: 'Schoonoorder Blond', claim: claim(2) }])).toEqual({ factuurId: 'f1', regels: [{ creditregel: 1, factuurregel: 1, claimId: 'c1' }], vragen: [] }));
    it('faalt: zonder referentie, of bij een andere leverancier, een vraag', () => { expect(koppelCredit({ ...cn, verwijstNaar: null }, bf, [])).toHaveProperty('vraag'); expect(koppelCredit({ ...cn, leverancierId: 'l2' }, bf, [])).toHaveProperty('vraag'); });
});
describe('CREDIT-02 Creditrekenaar', () => {
    const r = { origineelCents: 12480, eerderCents: [] as number[], creditCents: -520, eenheidFactuur: 'fles', eenheidCredit: 'Fles' };
    it('slaagt: 520 op 12480 geeft rest 11960', () => expect(rekenCredit(r)).toEqual({ correctieCents: 520, restCents: 11960 }));
    it('faalt: groter dan wat openstaat, plus-bedrag of andere eenheid', () => { for (const o of [{ eerderCents: [-12000] }, { creditCents: 520 }, { eenheidCredit: 'doos' }]) expect(rekenCredit({ ...r, ...o })).toHaveProperty('afwijking'); });
});
describe('CREDIT-03 Retourcontroleur', () => {
    it('slaagt: nee = retourhoeveelheid 0', () => expect(controleerRetour({ terug: 'nee', door: 'Jan' })).toEqual({ soort: 'alleen_prijs', aantal: 0 }));
    it('faalt: weet ik niet, of ja zonder partij, blijft open', () => { expect(controleerRetour({ terug: 'weet ik niet', door: 'Jan' }).soort).toBe('open'); expect(controleerRetour({ terug: 'ja', aantal: 2, partij: null, door: 'Jan' }).soort).toBe('open'); });
});
describe('CREDIT-04 Retourboeker', () => {
    const o = retouropdracht({ id: 'r1', artikelId: 'blond', aantal: 2, partij: 'P1', standNu: 0, op: DAG })!, akkoord: Akkoord = { besluitId: 'b', actie: 'boek retour', bestemming: 'voorraad:blond', versie: 1, door: 'mathijs' };
    it('slaagt: één mutatie van min 2 uit de aparte plek', () => { const l = new Voorraadlogboek(); voerUit(o, akkoord, l, echt); expect(l.mutaties).toMatchObject([{ delta: -2, plek: 'apart' }]); });
    it('faalt: opnieuw geeft geen tweede; niets terug geeft geen opdracht', () => {
        const l = new Voorraadlogboek(); voerUit(o, akkoord, l, echt); voerUit(o, akkoord, l, echt);
        expect(l.mutaties).toHaveLength(1);
        expect(retouropdracht({ id: 'r2', artikelId: 'blond', aantal: 0, partij: null, standNu: 0, op: DAG })).toBeNull();
    });
});
describe('CREDIT-05 Claimcontroleur', () => {
    it('slaagt: claim 2 en credit 2 = dicht', () => expect(sluitClaim(claim(2), [{ id: 'C', aantal: 2, soort: 'credit' }])).toMatchObject({ dicht: true, rest: 0 }));
    it('faalt: credit voor 1 laat 1 open, ook als hij twee keer komt', () => expect(sluitClaim(claim(2), [{ id: 'C', aantal: 1, soort: 'credit' }, { id: 'C', aantal: 1, soort: 'credit' }])).toMatchObject({ dicht: false, rest: 1 }));
});

describe('KADO-51 Kadobon aanmaken', () => {
    it('slaagt: nieuwe code met saldo 2500', () => expect(kadosaldo(new Kadoboek().maak('KB-TEST-01', 2500, DAG))).toBe(2500));
    it('faalt: bestaande code, of een medewerker', () => { const k = new Kadoboek(); k.maak('KB-TEST-01', 2500, DAG); expect(() => k.maak('kb-test-01 ', 100, DAG)).toThrow('bestaat al'); expect(() => k.maak('KB-TEST-02', 100, DAG, JAN)).toThrow(); });
});
describe('KADO-52 Kadobon gebruiken', () => {
    it('slaagt: 1000 van 2500 laat 1500 over, pas als de kassabon binnen is en één keer', () => {
        const k = new Kadoboek(), b = k.maak('KB-TEST-01', 2500, DAG);
        k.reserveer('KB-TEST-01', 1000, 'bon1', true);
        expect(kadosaldo(b)).toBe(2500);
        expect([k.schrijfAf('KB-TEST-01', 'bon1', DAG), k.schrijfAf('KB-TEST-01', 'bon1', DAG)]).toEqual([1500, 1500]);
    });
    it('faalt: zonder internet, of meer dan er vrij is', () => {
        const k = new Kadoboek(); k.maak('KB-TEST-01', 2500, DAG);
        expect(k.reserveer('KB-TEST-01', 1000, 'bon1', false)).toMatchObject({ ok: false });
        k.reserveer('KB-TEST-01', 2000, 'bon1', true);
        expect(k.reserveer('KB-TEST-01', 1000, 'bon2', true)).toMatchObject({ ok: false });
    });
});
describe('KADO-53 Openstaande kadobonnen', () => {
    it('slaagt: 1500 saldo is 1500 verplichting en geen omzet', () => { const k = new Kadoboek(), b = k.maak('KB-TEST-01', 2500, '2027-01-01'); k.reserveer('KB-TEST-01', 1000, 'b1', true); k.schrijfAf('KB-TEST-01', 'b1', '2027-01-05'); expect(kadoverplichting([b], DAG)).toEqual({ verplichtingCents: 1500, omzetCents: 0, verlopen: [] }); expect(kadoverplichting([b], '2027-01-02').verplichtingCents).toBe(2500); });
    it('faalt: een verlopen bon staat apart met een vraag', () => expect(kadoverplichting([new Kadoboek().maak('X', 2500, '2026-01-01', MATHIJS, '2026-12-31')], DAG)).toMatchObject({ verplichtingCents: 0, verlopen: [{ cents: 2500 }] }));
});
