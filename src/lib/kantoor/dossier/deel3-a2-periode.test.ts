/** Onderdeel 3, blok A4 t/m A6: maand en jaar, voorraad, inkoop, inzicht. Per kaart: slaagt en faalt. */
import { describe, expect, it } from 'vitest';
import type { Modus } from '../poortwachterServer';
import { MATHIJS, VEILIGE_KEUZES, type Persoon } from './basis';
import { bewaakLevering, maakConceptorder, opdrachtBestelling, rekenBehoefte, rekenColli, tikVerstuurd, vergelijkLeveranciers, Voorraadwachter, type Bestelling } from './inkoop';
import { analyseerBeschikbaarheid, analyseerDerving, analyseerMarge, analyseerVerkoop, keurAssortiment, maakWeekrapport, meetCampagne, opdrachtAssortiment } from './inzicht';
import { controleerMaand, controleerPeriode, leesRitten, maakBtwconcept, maakJaaroverzicht, maakPakket, Maandboek, maandenVan, Stukkenkast, type Maandbron, type Maandcijfers, type Maandinvoer, type Pakket } from './maand';
import { voerUit, type Akkoord } from './uitvoer';
import { begintelling, correctieopdracht, Dervinglijst, naDeTelling, nettoTekort, onderbreek, onderzoekVerschil, pakvolgorde, REGEL_BEKEND_BIER, Regelschakelaar, rondTellingAf, voorraadbeeld, Voorraadlogboek, vrijeVoorraad, vulTelling, type Mutatie } from './voorraad';

const JAN: Persoon = { naam: 'Jan', rol: 'medewerker', ingewerkt: true }, DAG = '2027-01-09';
const goed: Maandinvoer = { maand: '2026-12', uitzonderingen: [], verzendbakken: [{ apparaat: 'tablet 1', wachtend: 0 }], bank: { ingelezen: true, nietGekoppeld: [] }, geldverschillen: [], bonnenZonderCategorie: [], teControleren: [], rittenGaten: [] };
const cijfers = (maand: string, o: Partial<Maandcijfers> = {}): Maandcijfers => ({ maand, omzet: [{ pct: 21, grondslagCents: 10000, btwCents: 2100 }, { pct: 9, grondslagCents: 20000, btwCents: 1800 }], voorbelasting: [{ pct: 21, grondslagCents: 5000, btwCents: 1050 }], inkoopExclCents: 12000, kosten: [{ categorie: 'energie', exclCents: 3000 }], bonnen: 31, uitgeslotenDagen: [], ...o });

describe('BANK-04 Periodecontroleur', () => {
    const dag = (o: object = {}) => ({ dag: DAG, bonnen: 5, dagstaten: [{ apparaat: 'tablet 1' }], apparatenMetBonnen: ['tablet 1'], ...o });
    it('slaagt: een dag met bonnen maar zonder dagstaat is een uitzondering; dubbel telt ook', () => {
        expect(controleerPeriode({ dagen: [dag(), dag({ dag: '2027-01-10', dagstaten: [] })], bronnen: [] })).toMatchObject({ verkoopdagen: 2, metDagstaat: 1, uitzonderingen: [{ kanaal: 'dagstaat', tekst: expect.stringContaining('2027-01-10') }] });
        const u = controleerPeriode({ dagen: [dag({ dagstaten: [{ apparaat: 'tablet 1' }, { apparaat: 'tablet 1' }] })], bronnen: [{ kanaal: 'webshop', id: 'o1', over: 'HB-TEST-1', cents: 100 }, { kanaal: 'webshop', id: 'o1', over: 'HB-TEST-1', cents: 100 }, { kanaal: 'factuur', id: 'f9', over: 'HB-TEST-1', cents: 100 }] });
        expect(u.uitzonderingen).toHaveLength(3);
        expect(u.perKanaal).toEqual({ webshop: 100, factuur: 100 });
    });
    it('faalt: een uitgesloten testdag telt niet mee en staat erbij', () => expect(controleerPeriode({ dagen: [dag({ dagstaten: [], uitgesloten: 'testdag' })], bronnen: [] })).toMatchObject({ uitzonderingen: [], verkoopdagen: 0, nietMeegeteld: [{ dag: DAG, reden: 'testdag' }] }));
});

describe('GELD-53 Ritten- en urenlezer', () => {
    const cat = { id: 'catering', datum: '2026-12-12', plek: 'elders' as const };
    it('slaagt: winkelwerk vraagt geen rit, de catering elders blijft open', () => expect(leesRitten('2026-12', { activiteiten: [{ id: 'winkel', datum: '2026-12-11', plek: 'eigen winkel' }, cat], ritten: [], diensten: [] }).gaten).toEqual([{ soort: 'rit ontbreekt', id: 'catering', datum: '2026-12-12' }]));
    it('faalt: geen verzonnen kilometers of uren; onbekend is geen nul; alleen Mathijs zegt geen rit nodig', () => {
        const r = leesRitten('2026-12', { activiteiten: [{ ...cat, geenRitNodig: { door: JAN, reden: 'x' } }], ritten: [{ id: 'r1', activiteitId: null, datum: '2026-12-01', km: null }, { id: 'r2', activiteitId: null, datum: '2026-12-02', km: 12.5 }], diensten: [{ id: 'd1', datum: '2026-12-01', uren: null }] });
        expect(r).toMatchObject({ km: { bekend: 12.5, onbekend: 1 }, uren: { bekend: 0, onbekend: 1 } });
        expect(r.gaten).toHaveLength(3);
        expect(leesRitten('2026-12', { activiteiten: [{ ...cat, geenRitNodig: { door: MATHIJS, reden: 'naast de deur' } }], ritten: [], diensten: [] }).gaten).toEqual([]);
    });
});

describe('BANK-51 Maandcontrole', () => {
    it('slaagt: één losse bankregel staat open met die regel erbij', () => {
        const c = controleerMaand({ ...goed, bank: { ingelezen: true, nietGekoppeld: ['B-0007'] } });
        expect(c.punten.filter((p) => p.stand === 'open')).toEqual([{ punt: 'bankregels', stand: 'open', details: ['B-0007'] }]);
        expect(c.punten.filter((p) => p.stand === 'goed')).toHaveLength(6);
        expect(controleerMaand(goed)).toMatchObject({ advies: 'afsluiten', voorlopig: false });
    });
    it('faalt: bonnen in een verzendbak = niet afsluiten, met het apparaat; niet gelezen = onbekend', () => {
        const c = controleerMaand({ ...goed, verzendbakken: [{ apparaat: 'tablet 2', wachtend: 3 }] });
        expect(c.advies).toBe('niet afsluiten');
        expect(c.punten[1]).toMatchObject({ stand: 'open', details: ['tablet 2: 3 bonnen wachten'] });
        for (const o of [{ verzendbakken: null }, { verzendbakken: [] }, { geldverschillen: null }, { verzendbakken: [{ apparaat: 'x', wachtend: null }] }]) { const x = controleerMaand({ ...goed, ...o }); expect(x.advies).toBe('niet afsluiten'); expect(x.punten.some((p) => p.stand === 'onbekend')).toBe(true); }
        expect(controleerMaand({ ...goed, bank: { ingelezen: false, nietGekoppeld: [] } }).voorlopig).toBe(true);
    });
});

describe('BANK-52 Maand afsluiten of heropenen', () => {
    const sluit = (m: Maandboek, i = goed, o: object = {}) => m.sluit(cijfers('2026-12'), controleerMaand(i), { door: MATHIJS, op: '2027-01-05', ...o });
    const laat = { id: 'bon-laat', maand: '2026-12', cents: 495, bron: 'bon van tablet 2' };
    it('slaagt: een late bon geeft een correctie en pakket versie 2; versie 1 bestaat nog', () => {
        const m = new Maandboek(); sluit(m);
        expect(m.isDicht('2026-12')).toBe(true);
        expect(m.laat(laat, cijfers('2026-12', { bonnen: 32 }), '2027-01-11')).toMatchObject({ stand: 'controle nodig', correcties: [expect.stringContaining('bon-laat')] });
        expect(m.laat(laat, cijfers('2026-12', { bonnen: 32 }), '2027-01-11')).toBeNull();
        const p = m.kast.versies<Pakket>('pakket', '2026-12');
        expect(p.map((x) => [x.versie, x.inhoud.bonnen, x.inhoud.voorlopig])).toEqual([[1, 31, false], [2, 32, true]]);
        expect(sluit(m)).toMatchObject({ stand: 'gesloten', versie: 3, correcties: [expect.stringContaining('bon-laat')] });
    });
    it('slaagt (B13): met een open verschil alleen met reden; het verschil blijft in het pakket', () => {
        const open = { ...goed, bank: { ingelezen: true, nietGekoppeld: ['B-0007'] } }, m = new Maandboek();
        expect(() => sluit(m, open)).toThrow('bankregels');
        sluit(m, open, { redenen: { bankregels: 'wacht op de bank' } });
        expect(m.kast.versies<Pakket>('pakket', '2026-12')[0].inhoud.openPunten[0]).toContain('wacht op de bank');
        expect(() => sluit(new Maandboek(new Stukkenkast(), { ...VEILIGE_KEUZES, maandDichtMetVerschil: false }), open, { redenen: { bankregels: 'x' } })).toThrow('zonder open verschillen');
    });
    it('faalt: een ander dan Mathijs sluit of opent niets, en zonder bank blijft de maand open', () => {
        const m = new Maandboek();
        expect(() => sluit(m, goed, { door: JAN })).toThrow('Mathijs');
        expect(() => sluit(m, { ...goed, bank: null }, { redenen: { bankregels: 'x' } })).toThrow('voorlopig');
        sluit(m);
        expect(() => m.heropen('2026-12', { door: JAN, op: DAG, reden: 'x' })).toThrow('Mathijs');
        expect(() => m.heropen('2026-12', { door: MATHIJS, op: DAG, reden: '' })).toThrow('reden');
        expect(m.heropen('2026-12', { door: MATHIJS, op: DAG, reden: 'fout gevonden' })).toMatchObject({ stand: 'heropend', versie: 2 });
        expect(m.versies[0].stand).toBe('gesloten');
    });
});

describe('BANK-06 Dossiermaker boekhouder', () => {
    const c = controleerMaand({ ...goed, teControleren: ['bon 12'] });
    it('slaagt: een gesloten maand geeft één pakket met de open punten', () => expect(maakPakket(cijfers('2026-12'), { gesloten: true, controle: c, redenen: {}, correcties: [] })).toMatchObject({ naam: 'Pakket 2026-12', voorlopig: false, openPunten: ['te controleren (open): bon 12'], bonnen: 31 }));
    it('faalt: niet gesloten heet voorlopig', () => expect(maakPakket(cijfers('2026-12'), { gesloten: false, controle: c, redenen: {}, correcties: [] })).toMatchObject({ naam: 'Pakket 2026-12 (voorlopig)', voorlopig: true }));
});

const jaar = (o: Record<string, Partial<Maandbron>> = {}) => Object.fromEntries(maandenVan(2027).map((m) => [m, { cijfers: cijfers(m), gesloten: true, versie: 1, ...o[m] }])) as Record<string, Maandbron>;
describe('GELD-51 Btw-klaarzetter', () => {
    it('slaagt: één concept dat optelt tot de bronnen', () => {
        const c = maakBtwconcept(2027, 1, jaar({ '2027-02': { cijfers: cijfers('2027-02', { uitgeslotenDagen: ['2027-02-03'] }), versie: 2 } }));
        expect(c).toMatchObject({ voorlopig: false, verschuldigd: [{ pct: 21, btwCents: 6300 }, { pct: 9, btwCents: 5400 }], voorbelastingCents: 3150, saldoCents: 8550, uitgeslotenDagen: ['2027-02-03'], uitVersies: { '2027-02': 2 } });
        const k = new Stukkenkast(); k.leg('btw', c.periode, c, DAG); k.leg('btw', c.periode, c, DAG);
        expect(k.versies('btw', '2027-K1')).toHaveLength(1);
    });
    it('faalt: een open maand is voorlopig, en onbekende voorbelasting geeft geen saldo', () => {
        expect(maakBtwconcept(2027, 1, jaar({ '2027-03': { gesloten: false } }))).toMatchObject({ voorlopig: true, nietDicht: ['2027-03'] });
        expect(maakBtwconcept(2027, 1, jaar({ '2027-03': { cijfers: cijfers('2027-03', { voorbelasting: null }) } })).saldoCents).toBeNull();
        expect(maakBtwconcept(2027, 1, {})).toMatchObject({ voorlopig: true, ontbreekt: ['2027-01', '2027-02', '2027-03'], saldoCents: null });
    });
});
describe('GELD-52 Jaarwerk-klaarzetter', () => {
    const apart = { investeringen: [], privegebruikCents: 1200, ritten: [], openPosten: [] };
    it('slaagt: 12 gesloten maanden tellen op tot de som', () => expect(maakJaaroverzicht(2027, jaar(), apart)).toMatchObject({ voorlopig: false, omzetExclCents: 360000, inkoopExclCents: 144000, kosten: [{ categorie: 'energie', exclCents: 36000 }], resultaatCents: 180000, onbekend: [] }));
    it('faalt: één open maand is voorlopig met die maand erbij; onbekend blijft onbekend', () => {
        expect(maakJaaroverzicht(2027, jaar({ '2027-12': { gesloten: false } }), apart)).toMatchObject({ voorlopig: true, nietDicht: ['2027-12'] });
        expect(maakJaaroverzicht(2027, jaar({ '2027-12': { cijfers: null } }), { ...apart, privegebruikCents: null })).toMatchObject({ resultaatCents: null, onbekend: ['cijfers van 2027-12', 'inkoop', 'privégebruik'] });
    });
});

const mut = (id: string, delta: number, soort: Mutatie['soort'] = 'ontvangst', o: Partial<Mutatie> = {}): Mutatie => ({ id, artikelId: 'blond', plek: 'winkel', partij: null, delta, soort, reden: null, op: DAG, door: 'Jan', ...o });
describe('STAND-01 Standbeheerder', () => {
    it('slaagt: eerste telling 0 plus 46 = 46, dubbele regel telt één keer', () => expect(voorraadbeeld('blond', [mut('0', 0, 'telling'), mut('1', 46), mut('1', 46)])).toMatchObject({ stand: 46, per: [{ plek: 'winkel', stand: 46 }] }));
    it('faalt: zonder eerste telling niet bijgehouden', () => expect(voorraadbeeld('blond', [mut('1', 46)]).stand).toBe('niet bijgehouden'));
});
describe('STAND-02 Vrijevoorraadbeheerder', () => {
    it('slaagt: 46 min 4 is 42', () => expect(vrijeVoorraad(46, 4)).toEqual({ vrij: 42, tekort: 0, melding: null }));
    it('faalt: meer gereserveerd geeft 0 met een melding; onbekend is geen nul', () => { expect(vrijeVoorraad(3, 5)).toMatchObject({ vrij: 0, tekort: 2, melding: expect.any(String) }); expect(vrijeVoorraad(null, 0).vrij).toBeNull(); });
});
describe('STAND-03 Houdbaarheidsplanner', () => {
    const p = (id: string, datum: string | null, bevestigdDoor: string | null = 'Jan') => ({ id, vrijgegeven: true, datum, bevestigdDoor });
    it('slaagt: de vroegste bovenaan', () => expect(pakvolgorde([p('PP-02', '2027-03-01'), p('PP-01', '2027-02-01')]).volgorde.map((x) => x.id)).toEqual(['PP-01', 'PP-02']));
    it('faalt: zonder datum, of een datum die niemand bevestigde, staat apart', () => expect(pakvolgorde([p('a', null), p('b', '2027-02-01', null), { ...p('c', '2027-02-01'), vrijgegeven: false }])).toMatchObject({ volgorde: [], datumOnbekend: [{ id: 'a' }, { id: 'b' }], nietVrij: [{ id: 'c' }] }));
});
describe('STAND-04 Tekortmelder', () => {
    it('slaagt: minimum 12, vrij 10 = 2; vraag telt mee tot de datum', () => { expect(nettoTekort({ vrij: 10, minimum: 12 })).toEqual({ tekort: 2 }); expect(nettoTekort({ vrij: 10, minimum: 12, vraag: [{ datum: '2027-01-10', aantal: 5 }, { datum: '2027-02-10', aantal: 9 }], totEnMet: '2027-01-15' })).toEqual({ tekort: 7 }); });
    it('faalt: zonder minimum geen melding', () => expect(nettoTekort({ vrij: 0, minimum: null })).toHaveProperty('geenMelding'));
});
describe('STAND-05 Voorraadteller', () => {
    const t = begintelling('koeling', ['blond', 'worst'], 'Jan', '14:00');
    it('slaagt: volledige telling met tijden en onderbreking', () => expect(rondTellingAf(onderbreek(vulTelling(vulTelling(t, 'blond', 45), 'worst', 0), 'blond', -1, '14:10'), '14:20')).toMatchObject({ mist: [], staat: { status: 'klaar', start: '14:00', einde: '14:20', onderbrekingen: [{ delta: -1 }] } }));
    it('faalt: een afgebroken telling blijft open', () => expect(rondTellingAf(vulTelling(t, 'blond', 45), '14:20')).toMatchObject({ mist: ['worst'], staat: { status: 'open', einde: null } }));
});
describe('STAND-06 Voorraadonderzoeker', () => {
    const b = { standBijStart: 48, bewegingen: [{ delta: -2, op: '14:05' }, { delta: -5, op: '14:30' }], start: '14:00', telmoment: '14:20', geteld: 45 };
    it('slaagt: 1 breuk verklaart het verschil van 1', () => expect(onderzoekVerschil({ ...b, meldingen: [{ delta: -1, tekst: 'breuk' }] })).toEqual({ verwacht: 46, verschil: -1, verklaard: -1, onverklaard: 0, naarMathijs: false }));
    it('faalt: zonder beweging is het onverklaard; een melding verklaart nooit te veel', () => { expect(onderzoekVerschil({ ...b, meldingen: [] })).toMatchObject({ onverklaard: -1, naarMathijs: true }); expect(onderzoekVerschil({ ...b, geteld: 47, meldingen: [{ delta: -1, tekst: 'breuk' }] })).toMatchObject({ onverklaard: 1 }); expect(onderzoekVerschil({ ...b, meldingen: [{ delta: -9, tekst: 'breuk' }] })).toMatchObject({ verklaard: -1 }); });
});
describe('STAND-07 Correctieboeker', () => {
    const echt = { modi: new Map<string, Modus>([['voorraad', 'echt']]), soort: 'voorraad' }, akkoord: Akkoord = { besluitId: 'b', actie: 'corrigeer', bestemming: 'voorraad:blond', versie: 1, door: 'mathijs' };
    const o = correctieopdracht({ id: 'c1', artikelId: 'blond', plek: 'winkel', delta: -1, reden: 'telverschil', standNu: 46, op: DAG });
    it('slaagt: min 1 bij stand 46 = 45, met één mutatie', () => { const l = new Voorraadlogboek([mut('0', 46, 'telling')]); expect(l.verouderd(o)).toBeNull(); voerUit(o, akkoord, l, echt); voerUit(o, akkoord, l, echt); expect(l.stand('blond')).toBe(45); expect(l.mutaties).toHaveLength(2); expect(l.verouderd(o)).toBeNull(); });
    it('faalt: de stand is intussen veranderd = verouderd', () => expect(new Voorraadlogboek([mut('0', 44, 'telling')]).verouderd(o)).toContain('nu 44'));
});
describe('STAND-51 Derving registreren', () => {
    const d = { tikId: 't1', artikelId: 'blond', plek: 'winkel', aantal: 1, reden: 'weggooien', door: 'Jan', op: DAG };
    it('slaagt: min 1 met die reden, één keer; privé staat apart', () => { const l = new Dervinglijst(); l.leg(d); l.leg(d); l.leg({ ...d, tikId: 't2', reden: 'privé' }); expect(l.alles).toMatchObject([{ delta: -1, reden: 'weggooien' }, { reden: 'privé' }]); expect(l.prive).toHaveLength(1); });
    it('faalt: zonder reden niet op te slaan', () => expect(() => new Dervinglijst().leg({ ...d, reden: null })).toThrow('reden'));
});

const regels = () => { const r = new Regelschakelaar(); r.zetAan({ soort: REGEL_BEKEND_BIER, reden: 'besluit B6', vanaf: '2027-01-01', tot: '2027-07-01' }, MATHIJS); return r; };
describe('BESLUIT-52 Vaste regel', () => {
    it('slaagt: geldt tot de einddatum, elke toepassing in het log, uitzetten kan altijd', () => {
        const r = regels();
        r.pasToe(REGEL_BEKEND_BIER, 'D-1', '2027-07-01'); r.pasToe(REGEL_BEKEND_BIER, 'D-1', '2027-07-01');
        expect(r.log).toHaveLength(1);
        expect(r.geldt(REGEL_BEKEND_BIER, '2027-07-02')).toBeNull();
        r.zetUit(REGEL_BEKEND_BIER, '2027-02-01');
        expect(r.pasToe(REGEL_BEKEND_BIER, 'D-2', '2027-02-02')).toBeNull();
    });
    it('faalt: zonder einddatum, zonder reden, door een ander, of voor iets dat nooit vanzelf mag', () => {
        const r = new Regelschakelaar(), b = { soort: 'kassa bijwerken', reden: 'x', vanaf: '2027-01-01', tot: '2027-02-01' as string | null };
        expect(() => r.zetAan({ ...b, tot: null }, MATHIJS)).toThrow('einddatum');
        expect(() => r.zetAan({ ...b, reden: '' }, MATHIJS)).toThrow('reden');
        expect(() => r.zetAan(b, JAN)).toThrow('Mathijs');
        for (const soort of ['factuur betalen', 'mail versturen', 'allergenen invullen', 'partij vrijgeven']) expect(() => r.zetAan({ ...b, soort }, MATHIJS)).toThrow('nooit vanzelf');
        expect(r.regels).toHaveLength(0);
    });
});
describe('ONTV-52 Vaste regel bekend bier', () => {
    const k = { variantId: 'blond-33', verpakking: 'fles', inkoopprijsCents: 260 }, t = { afgerond: true, verschil: 0 };
    const na = (o: object = {}, r = regels()) => naDeTelling({ nu: k, vorige: k, telling: t, regels: r, dossierId: 'D-1', dag: DAG, ...o });
    it('slaagt: alles gelijk = na de telling verkoopbaar', () => expect(na()).toEqual({ route: 'verkoopbaar', regelversie: 1 }));
    it('faalt: andere prijs geeft een prijsbesluit; verschil, eerste keer of regel uit gaat gewoon', () => {
        expect(na({ nu: { ...k, inkoopprijsCents: 270 } })).toEqual({ route: 'gewoon', redenen: ['andere inkoopprijs'], prijsbesluit: true });
        for (const o of [{ telling: { afgerond: true, verschil: 1 } }, { telling: { afgerond: false, verschil: 0 } }, { vorige: null }, { nu: { ...k, verpakking: 'blik' } }, { nu: { ...k, inkoopprijsCents: null } }]) expect(na(o).route).toBe('gewoon');
        expect(na({}, new Regelschakelaar()).route).toBe('gewoon');
    });
});

describe('INKOOP-01 Behoefteplanner', () => {
    const r = { artikelId: 'blond', datum: DAG, vraag: 48, minimum: null, voorraad: 10, openOrders: 24 };
    it('slaagt: 48 - 10 - 24 = 14', () => expect(rekenBehoefte(r).behoefte).toBe(14));
    it('faalt: zonder vraag en minimum 0; nooit onder nul; onbekende voorraad is geen nul', () => { expect(rekenBehoefte({ ...r, vraag: 0, voorraad: null }).behoefte).toBe(0); expect(rekenBehoefte({ ...r, voorraad: 99 }).behoefte).toBe(0); expect(rekenBehoefte({ ...r, voorraad: null })).toMatchObject({ behoefte: null, openPunt: expect.any(String) }); });
});
describe('INKOOP-03 Leveranciersvergelijker', () => {
    const a = { leverancier: 'A', colliPrijsCents: 6240, inhoud: 24, vrachtCents: 624, minimumCents: 0, levertOp: '2027-01-12' };
    it('slaagt: één keuze en één uitsluiting met reden', () => expect(vergelijkLeveranciers(14, '2027-01-13', [a, { ...a, leverancier: 'B', levertOp: '2027-01-20' }])).toMatchObject({ keuzes: [{ leverancier: 'A', colli: 1, totaalCents: 6864 }], uitgesloten: [{ leverancier: 'B', reden: expect.stringContaining('te laat') }] }));
    it('faalt: onbekende vracht staat op onbekend, niet op nul', () => expect(vergelijkLeveranciers(14, '2027-01-13', [{ ...a, vrachtCents: null }, { ...a, leverancier: 'C', vrachtCents: 9000 }]).keuzes).toMatchObject([{ leverancier: 'C' }, { leverancier: 'A', totaalCents: null, onbekend: ['vracht'] }]));
});
describe('INKOOP-04 Collirekenaar', () => {
    it('slaagt: 14 uit dozen van 24 = 1 doos, 10 over', () => expect(rekenColli(14, 24)).toEqual({ colli: 1, stuks: 24, over: 10 }));
    it('faalt: onbekende inhoud geeft geen voorstel', () => expect(rekenColli(14, null)).toHaveProperty('geenVoorstel'));
});
const best: Bestelling = { id: 'o1', versie: 1, leverancier: 'Brouwerij Voorbeeld', leverdatum: '2027-01-12', plek: 'Tramstraat', regels: [{ artikelId: 'blond', naam: 'Schoonoorder Blond', leverancierscode: 'SB-24', colli: 1 }] };
describe('INKOOP-05 Bestelschrijver', () => {
    it('slaagt: precies de gekozen regels, ook als de AI een aantal noemt', () => {
        expect(opdrachtBestelling(best).stukken[0]).toContain('1 x SB-24 Schoonoorder Blond');
        const c = maakConceptorder(best, '{"inleiding": "Graag 5 dozen!", "afsluiting": "Groet, Mathijs"}');
        expect(c.status).toBe('concept');
        expect(c.tekst).toContain('1 x SB-24 Schoonoorder Blond');
        expect(c.tekst).not.toContain('5 dozen');
        expect(c.tekst).toContain('Groet, Mathijs');
    });
    it('faalt: zonder leverancierscode staat er een vraagteken met een vraag', () => { const c = maakConceptorder({ ...best, regels: [{ ...best.regels[0], leverancierscode: null }] }, null); expect(c.tekst).toContain('1 x ? Schoonoorder Blond'); expect(c.vragen).toHaveLength(1); });
});
const concept = maakConceptorder(best, null), besteld = tikVerstuurd(concept, { door: MATHIJS, op: '2027-01-08', versie: 1 });
describe('INKOOP-06 Bestelverzender', () => {
    it('slaagt: Verstuurd maakt hem besteld met tijd', () => expect(besteld).toMatchObject({ status: 'besteld', verstuurd: { op: '2027-01-08' } }));
    it('faalt: zonder tik blijft het concept en wordt er niets verwacht; oude versie of ander persoon mag niet', () => { expect(bewaakLevering(best, concept, null, { vandaag: DAG, wachtdagen: 1 }).verwachting).toBeNull(); expect(() => tikVerstuurd(concept, { door: JAN, op: DAG, versie: 1 })).toThrow(); expect(() => tikVerstuurd({ ...concept, versie: 2 }, { door: MATHIJS, op: DAG, versie: 1 })).toThrow('veranderd'); });
});
describe('INKOOP-07 Leveringsbewaker', () => {
    it('slaagt: andere datum werkt de verwachting bij met een melding', () => expect(bewaakLevering(best, besteld, { leverdatum: '2027-01-13', regels: [{ artikelId: 'blond', colli: 2, naam: 'Blond' }, { artikelId: 'x', colli: 1, naam: 'Tripel' }] }, { vandaag: DAG, wachtdagen: 2 })).toMatchObject({ verwachting: { leverdatum: '2027-01-13', bevestigd: true }, meldingen: [expect.stringContaining('2027-01-13'), expect.stringContaining('2 in plaats van 1'), expect.stringContaining('vervanging')] }));
    it('faalt: geen bevestiging op tijd geeft een herinnering', () => { expect(bewaakLevering(best, besteld, null, { vandaag: '2027-01-11', wachtdagen: 2 }).herinnering).toContain('3 dagen'); expect(bewaakLevering(best, besteld, null, { vandaag: '2027-01-10', wachtdagen: 2 }).herinnering).toBeNull(); });
});
describe('INKOOP-51 Voorraadwachter', () => {
    const r = (vrij: number | null) => [{ artikelId: 'blond', naam: 'Blond', vrij, minimum: 12, partijen: [{ id: 'P1', datum: '2027-01-20' }] }];
    it('slaagt: onder het minimum is één melding; een datum dichtbij ook', () => { expect(new Voorraadwachter(null).kijk(r(10), DAG)).toHaveLength(1); expect(new Voorraadwachter(14).kijk(r(20), DAG)).toMatchObject([{ sleutel: 'datum:P1' }]); });
    it('faalt: blijft het eronder, dan geen tweede; na herstel mag het weer', () => { const w = new Voorraadwachter(null); expect([10, 9, 20, 8, null].map((v) => w.kijk(r(v), DAG).length)).toEqual([1, 0, 0, 1, 0]); });
});

describe('INZICHT-01 Verkoopanalist', () => {
    const open = ['2027-01-05', '2027-01-06', '2027-01-07', '2027-01-08'], v = (dag: string, aantal: number) => ({ artikelId: 'blond', dag, kanaal: 'winkel' as const, aantal });
    it('slaagt: 12 in 4 open dagen is 3 per dag, retour eraf', () => expect(analyseerVerkoop(['traag', 'blond'], [v(open[0], 8), v(open[1], 5), v(open[2], -1)], open)).toMatchObject([{ artikelId: 'blond', stuks: 12, perDag: 3 }, { artikelId: 'traag', stuks: 0 }]));
    it('faalt: dichte dagen tellen niet; helemaal dicht geeft geen gemiddelde', () => { expect(analyseerVerkoop(['blond'], [v('2027-01-04', 9), v(open[0], 4)], open.slice(0, 2))[0]).toMatchObject({ stuks: 4, perDag: 2 }); expect(analyseerVerkoop(['blond'], [], [])[0].perDag).toBeNull(); });
});
describe('INZICHT-02 Margeanalist', () => {
    it('slaagt: 12 x (409 - 260) = 1788', () => expect(analyseerMarge([{ aantal: 12, verkoopExCents: 409, inkoopCents: 260 }])).toMatchObject({ margeCents: 1788, gedektPct: 100, margePct: 36 }));
    it('faalt: zonder kostprijs telt een regel niet mee en staat het gedekte deel erbij', () => { expect(analyseerMarge([{ aantal: 1, verkoopExCents: 400, inkoopCents: 100 }, { aantal: 1, verkoopExCents: 400, inkoopCents: null }])).toMatchObject({ margeCents: 300, gedektPct: 50 }); expect(analyseerMarge([{ aantal: 1, verkoopExCents: 400, inkoopCents: null }]).margeCents).toBeNull(); });
});
describe('INZICHT-03 Dervingsanalist', () => {
    const d = { artikelId: 'blond', op: DAG, aantal: 2, reden: 'breuk' as string | null, inkoopCents: 260 as number | null };
    it('slaagt: 2 x 260 = 520 cent', () => expect(analyseerDerving([d])).toEqual([{ maand: '2027-01', artikelId: 'blond', reden: 'breuk', aantal: 2, waardeCents: 520, zonderPrijs: 0 }]));
    it('faalt: zonder reden = reden onbekend; zonder prijs is de waarde onbekend', () => expect(analyseerDerving([{ ...d, reden: null, inkoopCents: null }])).toMatchObject([{ reden: 'reden onbekend', waardeCents: null, zonderPrijs: 2 }]));
});
describe('INZICHT-04 Beschikbaarheidsanalist', () => {
    it('slaagt: vrij 0 en winkel dicht worden gemarkeerd', () => expect(analyseerBeschikbaarheid([{ dag: 'wo', open: true, vrij: 0 }, { dag: 'do', open: false, vrij: 5 }, { dag: 'vr', open: true, vrij: 5 }])).toMatchObject({ nietMeetellen: ['wo', 'do'], onbekend: false }));
    it('faalt: niet bijgehouden is onbekend', () => expect(analyseerBeschikbaarheid([{ dag: 'wo', open: true, vrij: null }])).toMatchObject({ dagen: [{ stand: 'onbekend' }], nietMeetellen: [], onbekend: true }));
});
describe('INZICHT-06 Assortimentsadviseur', () => {
    const c = [{ artikelId: 'blond', naam: 'Schoonoorder Blond', perDag: 3, margePct: 36, dagen: 20 }], a = '{"product": "een donker bier", "proef": "1 doos naast de blond", "stopcriterium": "stoppen als het na een maand niet verkoopt", "steunt_op": [1]}';
    it('slaagt: één voorstel met stopcriterium en bron; er wordt niets besteld', () => { expect(opdrachtAssortiment(c, { minDagen: 10, ruimte: null, klantvragen: [] })).toHaveProperty('systeem'); expect(keurAssortiment(c, 10, a)).toMatchObject({ steuntOp: ['Schoonoorder Blond'], bestelt: false }); });
    it('faalt: te weinig cijfers, geen stopcriterium of geen bron', () => { expect(opdrachtAssortiment(c, { minDagen: 30, ruimte: null, klantvragen: [] })).toEqual({ geenVoorstel: 'te weinig cijfers' }); expect(keurAssortiment(c, null, a)).toHaveProperty('geenVoorstel'); expect(keurAssortiment(c, 10, a.replace(/"stopcriterium": "[^"]*"/, '"stopcriterium": ""'))).toHaveProperty('geenVoorstel'); expect(keurAssortiment(c, 10, a.replace('[1]', '[9]'))).toHaveProperty('geenVoorstel'); });
});
describe('INZICHT-51 Weekrapport', () => {
    it('slaagt: vier getallen op één pagina', () => expect(maakWeekrapport({ week: '2027-W03', omzetCents: 123450, marge: { cents: 40000, gedektPct: 80 }, aiCents: 110, tijdwinstMinuten: 45 })).toMatchObject({ regels: [{ waarde: '€ 1234,50' }, { waarde: '€ 400,00, over 80% van de omzet' }, { waarde: '€ 1,10' }, { waarde: '45 minuten' }], onbekend: [] }));
    it('faalt: niet gemeten staat er als onbekend', () => expect(maakWeekrapport({ week: 'x', omzetCents: 0, marge: null, aiCents: null, tijdwinstMinuten: null }).onbekend).toEqual(['Marge', 'AI-kosten', 'Tijdwinst']));
    it('faalt: een marge zonder één gedekte regel is onbekend', () => expect(maakWeekrapport({ week: 'x', omzetCents: 0, marge: { cents: null, gedektPct: 0 }, aiCents: 0, tijdwinstMinuten: 0 }).onbekend).toEqual(['Marge']));
});
describe('INZICHT-07 Campagnemeter', () => {
    const d = (dag: string, stuks: number, o = {}) => ({ dag, open: true, op: false, stuks, ...o });
    it('slaagt: verschil per dag met de beperkingen, zonder oorzaak', () => { const m = meetCampagne([d('2027-01-15', 10), d('2027-01-16', 20)], [d('2027-01-08', 6), d('2027-01-09', 10), d('2027-01-10', 99)]); expect(m).toMatchObject({ perDagActie: 15, perDagVergelijk: 8, verschilPerDag: 7 }); expect('beperkingen' in m && m.beperkingen).toContain('dit zegt niet waardoor het verschil komt'); });
    it('faalt: geen gelijke weekdag, of alles dicht, geeft geen uitkomst', () => { expect(meetCampagne([d('2027-01-15', 10)], [d('2027-01-09', 6)])).toHaveProperty('geenUitkomst'); expect(meetCampagne([d('2027-01-15', 10)], [d('2027-01-08', 6, { open: false })])).toHaveProperty('geenUitkomst'); });
});
