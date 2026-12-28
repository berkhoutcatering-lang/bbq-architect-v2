import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { eigenTekst, koppelAntwoorden, metLeerlog, telStand, vergelijkConcept, type ConceptWas, type Leerregel } from './leerlog';
import { verstuurAntwoord, type MailDeur, type MailKop, type VerstuurBron } from './versturen';

const CONCEPT = 'Hoi Jan,\n\nJe bestelling staat klaar op 23 december vanaf 09:00 uur. Het totaal is € 20,48 en dat betaal je bij het afhalen. Heb je nog een vraag, laat het dan gerust weten.\n\nGroet,\nMathijs';
const app = (a: string, b: string) => vergelijkConcept(a, b, { route: 'app' });
const gmail = (a: string, b: string) => vergelijkConcept(a, b, { route: 'gmail', handtekening: 'Hop & Bites\nSchoonoord' });

describe('vergelijkConcept', () => {
    it('gelijk is ongewijzigd', () => expect(app(CONCEPT, CONCEPT)).toEqual({ verschil: 'ongewijzigd', geschrapt: [], toegevoegd: [], bedrag_anders: false }));
    it('ander bedrag: bijgeschaafd, en alleen dát het anders is', () => {
        const r = app(CONCEPT, CONCEPT.replace('20,48', '24,80'));
        expect(r).toEqual({ verschil: 'bijgeschaafd', geschrapt: [], toegevoegd: [], bedrag_anders: true });
        expect(JSON.stringify(r)).not.toMatch(/\d/);
    });
    it('korting eruit gehaald', () => expect(app(`${CONCEPT.split('\n\nGroet')[0]} We geven 5% korting.`, CONCEPT)).toMatchObject({ verschil: 'bijgeschaafd', geschrapt: ['korting'] }));
    it('alleen open plekken ingevuld is geen correctie, ook niet met een nieuw bedrag', () => {
        const met = 'Hoi Tom,\n\nZaterdag 5 juli kan nog gewoon. Voor 40 gasten kom je uit op [in te vullen: prijs per persoon? of totaal]. Zal ik een offerte maken?';
        expect(app(met, met.replace(/\[.*\]/, '€ 25,00 per persoon'))).toMatchObject({ verschil: 'ingevuld', bedrag_anders: false });
        expect(app(`Hoi,\n\n[in te vullen: antwoord]\n\nFijne dag gewenst allemaal.`, 'Hoi,\n\nJa hoor.\n\nFijne dag gewenst allemaal.').verschil).toBe('ingevuld');
    });
    it('helemaal anders', () => expect(app(CONCEPT, 'Bel me even.').verschil).toBe('herschreven'));
    it('uit Gmail: afgebroken regels, citaat en een andere handtekening veranderen niets', () => {
        const uitGmail = 'Hoi Jan,\r\n\r\nJe bestelling staat klaar op 23 december vanaf 09:00 uur. Het totaal is\r\n€ 20,48 en dat betaal je bij het afhalen. Heb je nog een vraag, laat het dan\r\ngerust weten.\r\n\r\nMet vriendelijke groet,\r\nMathijs Berkhout\r\n06 00000000\r\n\r\nOp wo 16 dec 2026 om 09:12 schreef Jan <jan@voorbeeld.example>:\r\n> Staat het klaar?';
        expect(gmail(`${CONCEPT}\n\nHop & Bites\nSchoonoord`, eigenTekst(uitGmail)).verschil).toBe('ongewijzigd');
    });
    it('uit Gmail met niets van het concept erin: niet gebruikt, en daar leren we niets van', () => {
        expect(gmail(CONCEPT, 'Hoi Jan,\n\nIk bel je zo over die korting.\n\nGroet,\nMathijs')).toEqual({ verschil: 'niet_gebruikt', geschrapt: [], toegevoegd: [], bedrag_anders: false });
    });
    it('uit Gmail met een deel van het concept erin telt wel', () => expect(gmail(CONCEPT, CONCEPT.replace('09:00', '10:00')).verschil).toBe('bijgeschaafd'));
    it.each([
        ['Gmail breekt de kopregel', 'Op wo 16 dec 2026 om 09:12 schreef Jan <\njan@voorbeeld.example>:\n> Staat het klaar?'],
        ['Apple Mail', 'Op 16 dec 2026 om 09:12 heeft Jan <jan@voorbeeld.example> het volgende geschreven:\n\n> Staat het klaar?'],
    ])('citaat zonder groet erboven: %s', (_, kop) => {
        const c = 'Hoi Jan,\n\nOp 23 december 2026 om 09:00 uur staat je bestelling klaar.';
        expect(gmail(c, eigenTekst(`${c}\n\n${kop}`)).verschil).toBe('ongewijzigd');
    });
    it('veel open plekken tegen één lange zin blijft snel', () => {
        const t0 = performance.now();
        app(`${Array(12).fill('[in te vullen: x]').join(' en ')} klaar`, 'dit en dat '.repeat(4000));
        expect(performance.now() - t0).toBeLessThan(500);
    });
    it('leeg antwoord is onbekend', () => expect(gmail(CONCEPT, '').verschil).toBe('onbekend'));
});

describe('metLeerlog om het echte versturen heen', () => {
    beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => undefined); });
    afterEach(() => vi.restoreAllMocks());
    const was: ConceptWas = { id: 'c1', tekst: CONCEPT, map: 'aanvragen', handtekening: '' };
    function opzet(o: { lees?: () => Promise<ConceptWas | null>; bewaar?: (r: Leerregel) => Promise<void> } = {}) {
        let status = 'open', verzonden = 0;
        const stappen: string[] = [], regels: Leerregel[] = [];
        const kop = (): MailKop => ({ status, hoe: null, map: 'aanvragen', gmailId: 'g', threadId: 't', messageId: null, references: null, vanEmail: 'jan@voorbeeld.example', vanNaam: 'Jan', klantId: null });
        const deur: MailDeur = {
            claim: async () => { if (status !== 'open') return null; status = 'bezig'; return kop(); },
            laatLos: async () => { status = 'open'; }, rondAf: async () => { status = 'afgehandeld'; }, conceptVerstuurd: async () => { stappen.push('overschreven'); },
            logVerzonden: async () => { stappen.push('gelogd'); }, zetOpen: async () => null, lees: async () => kop(), zetMap: async () => {}, bewaarRegel: async () => {}, labelId: async () => null,
        };
        const bron = { verstuur: async () => { verzonden++; stappen.push('verstuurd'); }, wijzigLabels: async () => {} } as unknown as VerstuurBron;
        const om = metLeerlog(deur, { lees: async () => { stappen.push('gelezen'); return o.lees ? o.lees() : was; }, bewaar: o.bewaar ?? (async (r) => { regels.push(r); }), controle: 'klopt', oordeel: null, wachtMs: 20 });
        const stuur = (tekst = CONCEPT) => verstuurAntwoord(om, bron, { mailId: 'm1', onderwerp: 'Re: x', tekst, van: 'ik@voorbeeld.example' });
        return { stuur, regels, stappen, verzonden: () => verzonden };
    }
    it('leest pas nadat de mail weg is, en vóór het overschrijven', async () => {
        const x = opzet();
        expect(await x.stuur()).toEqual({ ok: true });
        expect(x.stappen).toEqual(['verstuurd', 'gelezen', 'overschreven', 'gelogd']);
        expect(x.regels).toEqual([{ concept_id: 'c1', route: 'app', map: 'aanvragen', controle: 'klopt', oordeel: null, verschil: 'ongewijzigd', geschrapt: [], toegevoegd: [], bedrag_anders: false }]);
    });
    it('twee keer klikken: één mail, één regel', async () => {
        const x = opzet();
        const [a, b] = await Promise.all([x.stuur(), x.stuur()]);
        expect([a.ok, b.ok].sort()).toEqual([false, true]);
        expect([x.verzonden(), x.regels.length]).toEqual([1, 1]);
    });
    it('geen concept op het scherm: geen regel', async () => {
        const x = opzet({ lees: async () => null });
        expect((await x.stuur()).ok).toBe(true);
        expect(x.regels).toEqual([]);
    });
    const stuk: [string, Parameters<typeof opzet>[0]][] = [
        ['lezen mislukt', { lees: async () => { throw new Error('database weg'); } }], ['lezen blijft hangen', { lees: () => new Promise(() => undefined) }],
        ['bewaren mislukt', { bewaar: async () => { throw new Error('tabel weg'); } }], ['bewaren blijft hangen', { bewaar: () => new Promise(() => undefined) }],
        ['lezen gooit meteen', { lees: () => { throw new Error('stuk'); } }],
    ];
    it.each(stuk)('%s: de mail is gewoon weg, één keer, en de gewone stappen gaan door', async (_, o) => {
        const x = opzet(o);
        expect(await x.stuur()).toEqual({ ok: true });
        expect(await x.stuur()).toMatchObject({ ok: false });
        expect(x.verzonden()).toBe(1);
        expect(x.stappen).toEqual(['verstuurd', 'gelezen', 'overschreven', 'gelogd']);
    });
});

const MIN = 3_600_000;
describe('koppelAntwoorden: welk concept hoort bij zijn antwoord uit Gmail', () => {
    const c = (id: string, geschreven: number, o: Partial<{ status: string; gesprek: string; klant: string }> = {}) => ({ id, status: 'klaar', gesprek: 't', klant: 'jan@x.example', geschreven: geschreven * MIN, ...o });
    const a = (gmailId: string, verstuurd: number, gesprek = 't', aan = 'Jan <Jan@x.example>') => ({ gmailId, gesprek, verstuurd: verstuurd * MIN, aan });
    const namen = (x: ReturnType<typeof koppelAntwoorden>) => x.map((r) => `${r.conceptId}:${r.gmailId}`);
    it('het nieuwste concept van vóór zijn antwoord', () => expect(namen(koppelAntwoorden([c('oud', 1), c('nieuw', 2), c('later', 9)], [a('g', 5)]))).toEqual(['nieuw:g']));
    it('alleen zijn eerste antwoord telt', () => expect(namen(koppelAntwoorden([c('x', 1)], [a('g2', 6), a('g1', 5)]))).toEqual(['x:g1']));
    it('een ander gesprek of een antwoord van vóór het concept telt niet', () => expect(koppelAntwoorden([c('x', 4)], [a('g', 5, 'ander'), a('h', 3)])).toEqual([]));
    it('via de app verstuurd telt niet nog eens, en valt ook niet terug op een ouder concept', () => expect(koppelAntwoorden([c('oud', 1), c('app', 2, { status: 'verstuurd' })], [a('g', 5)])).toEqual([]));
    it('wat via de app wegging is geen antwoord op een ander concept in hetzelfde gesprek', () => {
        const twee = [c('m1', 1, { status: 'verstuurd' }), c('m2', 2)];
        const viaApp = [{ gesprek: 't', op: 5 * MIN + 4000 }];
        expect(koppelAntwoorden(twee, [a('app', 5)], viaApp)).toEqual([]);
        expect(namen(koppelAntwoorden(twee, [a('app', 5), a('zelf', 8)], viaApp))).toEqual(['m2:zelf']);
    });
    it('twee klanten in één gesprek: het antwoord hoort bij wie het kreeg; doorsturen aan een ander telt niet', () => {
        const twee = [c('jan', 1), c('eva', 2, { klant: 'eva@x.example' })];
        expect(namen(koppelAntwoorden(twee, [a('g', 5)]))).toEqual(['jan:g']);
        expect(koppelAntwoorden(twee, [a('door', 5, 't', 'boekhouder@x.example')])).toEqual([]);
    });
    it('een vervangen concept is niet wat hij zag', () => expect(namen(koppelAntwoorden([c('weg', 1, { status: 'weg' }), c('x', 2)], [a('g', 5)]))).toEqual(['x:g']));
});

it('telStand telt elk antwoord in precies één groep', () => {
    const r = (verschil: Leerregel['verschil'], o: Partial<Leerregel> = {}) => ({ verschil, bedrag_anders: false, controle: 'klopt' as const, oordeel: null, ...o });
    const s = telStand([r('ongewijzigd'), r('ingevuld'), r('bijgeschaafd', { bedrag_anders: true, controle: 'let_op' }), r('herschreven', { controle: 'let_op', oordeel: 'onterecht' }), r('niet_gebruikt'), r('onbekend')]);
    expect(s).toEqual({ beantwoord: 6, zoGebruikt: 2, aangepast: 2, nietGebruikt: 1, onbekend: 1, bedragAnders: 1, letOp: 2, onterecht: 1 });
    expect(s.zoGebruikt + s.aangepast + s.nietGebruikt + s.onbekend).toBe(s.beantwoord);
});
