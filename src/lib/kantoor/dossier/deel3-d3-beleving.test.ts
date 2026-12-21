/** Onderdeel 3, blok D4 en D5: BELEEF en IDEE. Alles verzonnen; geen AI, geen internet, geen Experience-app. */
import { describe, expect, it } from 'vitest';
import { MATHIJS, type Persoon } from './basis';
import { controleerBronnen, Gastpaginas, geefVrij, keurQuiz, keurRoute, maakSelectie, opdrachtQuiz, opdrachtRoute, publiceeropdracht, testCode, type Onderdeel, type Quizbron, type Selectie } from './beleef';
import { Cadeauwacht, Ideeboek, ideebronnen, keurReceptidee, magZoeken, opdrachtIdee, opdrachtReceptidee, trendsMetBron, type Voorradig } from './idee';
import { leesTerug, voerUit } from './uitvoer';

const JAN: Persoon = { naam: 'Jan', rol: 'medewerker' }, j = (o: unknown) => JSON.stringify(o);
const doos: Onderdeel[] = [{ id: 'blond', naam: 'Testblond', soort: 'bier' }, { id: 'donker', naam: 'Testdonker', soort: 'bier' }, { id: 'worst', naam: 'Droge worst', soort: 'overig' }];
const sel = maakSelectie({ code: 'D-TEST-01', bevestigd: true, onderdelen: doos }) as Selectie;

describe('BELEEF-01 Inhoudsbeheerder', () => {
    it('slaagt: een doos met 3 onderdelen geeft precies die 3', () => { expect(sel).toEqual({ code: 'D-TEST-01', versie: 1, onderdelen: doos }); expect(maakSelectie({ code: 'D-TEST-01', bevestigd: true, onderdelen: [...doos].reverse() }, sel)).toBe(sel); });
    it('faalt: zonder vastgelegde inhoud geen selectie; andere inhoud is een nieuwe versie', () => { expect(maakSelectie({ code: 'x', bevestigd: true, onderdelen: null })).toHaveProperty('geenSelectie'); expect(maakSelectie({ code: 'x', bevestigd: false, onderdelen: doos })).toHaveProperty('geenSelectie'); expect(maakSelectie({ code: 'D-TEST-01', bevestigd: true, onderdelen: doos.slice(1) }, sel)).toMatchObject({ versie: 2 }); });
});
describe('BELEEF-02 Proeverijplanner', () => {
    const k = { blond: ['fris en licht', '6,5% alcohol'] }, feit = { w: 'fris en licht', bron: 'blond', p: 1, r: 1 };
    it('slaagt: 2 bieren zijn 2 rondes in volgorde', () => { expect(opdrachtRoute(sel, k).systeem).toContain('blond, donker'); expect(keurRoute(sel, { ...k, donker: ['smaak van karamel'] }, j({ rondes: [{ id: 'blond', zin: 'Fris en licht om mee te beginnen.', feit }, { id: 'donker', zin: 'Daarna karamel.', feit: { w: 'karamel', bron: 'donker', p: 1, r: 1 } }] }))).toMatchObject({ rondes: [{ nr: 1, id: 'blond', zin: 'Fris en licht om mee te beginnen.' }, { nr: 2, zin: 'Daarna karamel.' }] }); });
    it('faalt: zonder feitenkaart staat het bier er zonder uitleg; een score of los verhaal valt weg', () => {
        const r = (zin: string) => keurRoute(sel, k, j({ rondes: [{ id: 'blond', zin, feit }, { id: 'donker', zin: 'Lekker rond.', feit: null }] }));
        expect(r('Fris en licht.')).toMatchObject({ rondes: [{ zin: 'Fris en licht.' }, { id: 'donker', zin: null, waarom: 'geen feitenkaart' }] });
        for (const z of ['Fris en licht, 4 van de 5.', 'Fris en licht, ons beste bier.', 'Een mooi begin.', 'Heerlijk biertje.', 'Fris en licht. Echt waar.', 'Fris en licht met 8%.']) expect(r(z), z).toMatchObject({ rondes: [{ zin: null }, {}] });
        expect(keurRoute(sel, k, j({ rondes: [{ id: 'blond' }, { id: 'blond' }] }))).toHaveProperty('geenRoute');
    });
});
const bron = (o: Partial<Quizbron> = {}): Quizbron => ({ id: 'fiche', soort: 'fiche', url: 'https://voorbeeld.test/fiche', jaargang: 2026, tekst: 'Naam: Testblond\nStijl: tripel', ...o });
const qv = (o = {}) => ({ vraag: 'Welke stijl heeft dit bier?', antwoord: { w: 'tripel', bron: 'fiche', p: 1, r: 2 }, uitleg: 'Het is een tripel.', ...o });
const vragen = keurQuiz([bron()], j({ vragen: [qv()] })).vragen;
describe('BELEEF-03 Quizredacteur', () => {
    it('slaagt: een vraag met antwoord en bron', () => { expect(opdrachtQuiz('bier', [bron()])).toHaveProperty('systeem'); expect(vragen).toMatchObject([{ antwoord: 'tripel', bron: 'fiche', passage: 'Stijl: tripel', status: 'concept' }]); });
    it('faalt: geen bron is geen vraag; fout antwoord, antwoord in de vraag of dubbel valt af', () => { expect(opdrachtQuiz('bier', [bron({ tekst: ' ' })])).toHaveProperty('geenVragen'); expect(keurQuiz([bron()], j({ vragen: [qv({ vraag: 'Is dit een tripel?' })] })).afgevallen).toEqual(['vraag 1: het antwoord staat al in de vraag']); expect(keurQuiz([], j({ vragen: [qv()] })).vragen).toEqual([]); expect(keurQuiz([bron()], j({ vragen: [qv({ antwoord: { w: 'stout', bron: 'fiche', p: 1, r: 2 } }), qv({ vraag: 'Is dit een tripel?' }), qv({ uitleg: 'Sinds 1850.' }), qv(), qv()] }))).toMatchObject({ vragen: [{}], afgevallen: [expect.any(String), expect.any(String), expect.any(String), expect.stringContaining('al een vraag')] }); });
});
describe('BELEEF-04 Bronnencontroleur', () => {
    it('slaagt: het antwoord staat nog in de passage, dus te keuren; Mathijs geeft vrij', () => { const v = controleerBronnen(vragen, { fiche: bron() }); expect(v).toMatchObject([{ status: 'te keuren', reden: null }]); expect(geefVrij(v, MATHIJS)).toMatchObject([{ status: 'vrijgegeven' }]); expect(() => geefVrij(v, JAN)).toThrow('Mathijs'); });
    it('faalt: een bron die dicht, veranderd of van een ander jaar is laat de vraag vallen', () => { for (const b of [null, undefined, bron({ tekst: 'Naam: Testblond\nStijl: blond' }), bron({ tekst: 'x' }), bron({ jaargang: 2025 })]) { const v = controleerBronnen(vragen, { fiche: b }); expect(v[0].status).toBe('valt af'); expect(geefVrij(v, MATHIJS)).toEqual([]); } });
});
describe('BELEEF-05 QR-tester', () => {
    it('slaagt: de pagina toont precies de selectie', () => { expect(testCode('D-TEST-01', sel, { code: 'D-TEST-01', onderdelen: doos })).toEqual({ goed: true, verschillen: [] }); expect(testCode('X', null, null).goed).toBe(true); });
    it('faalt: een onbekende code met inhoud van een ander, of elk verschil, wordt gemeld', () => { expect(testCode('X', null, { code: 'X', onderdelen: doos })).toMatchObject({ goed: false, verschillen: [expect.stringContaining('van een ander')] }); expect(testCode('D-TEST-01', sel, { code: 'D-TEST-01', onderdelen: [...doos.slice(1), { id: 'kaas', naam: 'Kaas', soort: 'overig' }] }).verschillen).toEqual(['Testblond ontbreekt', 'Kaas hoort er niet bij']); expect(testCode('D-TEST-01', sel, null).goed).toBe(false); });
});
describe('BELEEF-06 Gastenpaginabeheerder', () => {
    const o = publiceeropdracht(sel), a = { besluitId: 'b1', actie: o.actie, bestemming: o.bestemming, versie: 1, door: 'mathijs' as const }, E = { modi: new Map([['experience', 'echt' as const]]), soort: 'experience' };
    it('slaagt: na akkoord ziet de gast de selectie voor die code', () => { const g = new Gastpaginas(); expect(voerUit(o, a, g, E).status).toBe('uitgevoerd'); expect(leesTerug(o.sleutel, g, () => testCode('D-TEST-01', sel, g.open('D-TEST-01')).goed).status).toBe('bevestigd'); expect(g.open('D-ANDER')).toBeNull(); });
    it('faalt: na het akkoord gewijzigd, geen akkoord of schaduw publiceert niets', () => { const g = new Gastpaginas(), nieuw = maakSelectie({ code: 'D-TEST-01', bevestigd: true, onderdelen: doos.slice(1) }, sel) as Selectie; expect(voerUit(publiceeropdracht(nieuw), a, g, E).status).toBe('verouderd'); expect(voerUit(o, null, g, E).status).toBe('akkoord_nodig'); expect(voerUit(o, a, g, { ...E, modi: new Map() }).status).toBe('schaduw'); expect(g.stand).toEqual({}); });
});

describe('IDEE-51 Dagpitcher', () => {
    const b = ideebronnen([{ tekst: 'Testdonker: 14 verkocht', nieuw: true }, { tekst: 'Oud cijfer: 99', nieuw: false }], ['Vaderdag']), feit = { w: '14', bron: 'cijfers', p: 1, r: 1 };
    it('slaagt: één idee met bron; dezelfde dag geen tweede', () => { const i = new Ideeboek(); expect(opdrachtIdee(b)).toHaveProperty('systeem'); expect(i.keur('d1', b, j({ tekst: 'Testdonker loopt goed. Zet het naast de worst.', feit }))).toMatchObject({ bron: 'cijfers p1 r1', uitgevoerd: false }); expect(i.keur('d1', b, j({ tekst: 'Iets anders.', feit }))).toMatchObject({ tekst: 'Testdonker loopt goed. Zet het naast de worst.' }); });
    it('faalt: geen nieuwe cijfers is geen idee; geen bron, prijs of te lang ook niet', () => { const oud = ideebronnen([{ tekst: 'x', nieuw: false }], ['Vaderdag']); expect(opdrachtIdee(oud)).toHaveProperty('geenIdee'); expect(new Ideeboek().keur('d', oud, j({ tekst: 'x', feit: { w: 'Vaderdag', bron: 'kalender', p: 1, r: 1 } }))).toHaveProperty('geenIdee'); for (const a of [{ tekst: 'Goed idee.', feit: null }, { tekst: 'Voor € 14 weg.', feit }, { tekst: 'Een. Twee. Drie.', feit }, { tekst: null }, { tekst: 'Maak er 20.', feit }]) expect(new Ideeboek().keur('d', b, j(a))).toHaveProperty('geenIdee'); });
});
describe('IDEE-52 Trendscout', () => {
    const v = { vraag: 'BBQ dit voorjaar', door: MATHIJS }, a = { door: MATHIJS, maxCents: 50, voorVraag: v.vraag };
    it('slaagt: met akkoord op de kosten mag het; elke trend heeft een link', () => { expect(magZoeken(v, 50, a)).toEqual({ mag: true }); expect(trendsMetBron(j({ trends: [{ wat: 'smoked butter', link: 'https://voorbeeld.test/1', toepassing: 'x' }, { wat: 'verzonnen', link: 'https://voorbeeld.test/9' }] }), [{ link: 'https://voorbeeld.test/1' }])).toHaveLength(1); });
    it('faalt: geen akkoord, te duur, onbekende kosten of niet op zijn vraag: er wordt niet gezocht', () => { expect(magZoeken(v, 50, null).mag).toBe(false); expect(magZoeken(v, 51, a).mag).toBe(false); expect(magZoeken(v, null, a).mag).toBe(false); expect(magZoeken({ ...v, door: JAN }, 0, a).mag).toBe(false); expect(magZoeken({ ...v, vraag: 'iets anders' }, 50, a).mag).toBe(false); expect(magZoeken(v, 50, { ...a, door: JAN }).mag).toBe(false); });
});
describe('IDEE-53 Receptbedenker', () => {
    const v: Voorradig[] = [{ naam: 'pulled pork', aantal: 1000, eenheid: 'g', prijsCents: 1200 }, { naam: 'broodje', aantal: 10, eenheid: 'st', prijsCents: 45 }, { naam: 'saus', aantal: 500, eenheid: 'ml', prijsCents: null }], r = (o = {}) => j({ naam: 'Broodje rest', ingredienten: [{ naam: 'pulled pork', aantal: 100 }, { naam: 'broodje', aantal: 1 }], stappen: ['Warm op'], ...o });
    it('slaagt: de software rekent de kostprijs', () => { expect(opdrachtReceptidee(v)).toHaveProperty('systeem'); expect(keurReceptidee(v, r())).toMatchObject({ kostprijsCents: 165, onvolledig: [], allergenen: null, houdbaarheid: null }); });
    it('faalt: een ingrediënt zonder prijs is onvolledig; niet voorradig, te veel of over allergenen valt af', () => { expect(keurReceptidee(v, r({ ingredienten: [{ naam: 'saus', aantal: 20 }] }))).toMatchObject({ kostprijsCents: null, onvolledig: ['saus: geen prijs'] }); for (const o of [{ ingredienten: [{ naam: 'kaviaar', aantal: 1 }] }, { ingredienten: [{ naam: 'broodje', aantal: 6 }, { naam: 'broodje', aantal: 6 }] }, { stappen: ['3 dagen houdbaar'] }, { stappen: Array(9).fill('x') }, { ingredienten: [{ naam: 'broodje', aantal: 0 }] }]) expect(keurReceptidee(v, r(o))).toHaveProperty('geenIdee'); expect(opdrachtReceptidee([])).toHaveProperty('geenIdee'); });
});
describe('IDEE-54 Cadeaumomentwachter', () => {
    it('slaagt: zes weken vooraf één herinnering, ook als de taak een dag uitviel', () => { const w = new Cadeauwacht(); expect(w.bekijk('2027-05-08').filter((m) => m.moment === 'Vaderdag')).toEqual([]); expect(w.bekijk('2027-05-10').filter((m) => m.moment === 'Vaderdag')).toMatchObject([{ datum: '2027-06-20' }]); expect(w.bekijk('2027-05-11').filter((m) => m.moment === 'Vaderdag')).toEqual([]); });
    it('faalt: een moment dat al is geweest geeft niets', () => { const m = [{ moment: 'X', datum: '2027-06-20', startKettingOp: '2027-05-09' }]; expect(new Cadeauwacht().bekijk('2027-06-20', m)).toEqual([]); expect(new Cadeauwacht().bekijk('2027-06-25', m)).toEqual([]); });
});
