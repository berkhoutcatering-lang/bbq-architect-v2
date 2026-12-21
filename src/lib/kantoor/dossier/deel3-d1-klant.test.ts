/** Onderdeel 3, blok D1: VRAAG, OFFERTE en KLANT. Verzonnen klanten, vaste testantwoorden, er gaat niets de deur uit. */
import { describe, expect, it } from 'vitest';
import { MATHIJS, type Persoon } from './basis';
import { bekendUit, checkAgenda, keurBriefing, Klachtmelder, maakAntwoord, maakReactie, maakVragen, opdrachtAanvraag, opdrachtAntwoord, opdrachtReactie, Opvolger, UITZOEKEN, VERIFICATIE, zoekKlant, zoekOrder, type Klant, type Klus } from './klant';
import { bewaakAkkoord, calculeer, Dieetboek, keurMenu, maakOffertetekst, magWeg, Offerteboek, offertefeiten, opdrachtMenu, opdrachtOfferte, type Kostenpost } from './offerte';
import { Proefpost, verstuur, type Zending } from './verzend';

const JAN: Persoon = { naam: 'Jan', rol: 'medewerker' }, j = (o: unknown) => JSON.stringify(o), NU = new Date('2027-01-11T09:00:00Z'), ECHT = new Map([['klantpost', 'echt' as const]]);

describe('VRAAG-01 Klantzoeker', () => {
    const k: Klant[] = [{ id: 'k1', naam: 'A. Voorbeeld', mail: ['Familie@voorbeeld.test'], telefoon: ['06-00000001'] }, { id: 'k2', naam: 'B. Voorbeeld', mail: ['b@voorbeeld.test'], telefoon: ['0031600000002'] }];
    it('slaagt: een bekend mailadres of nummer geeft één voorstel', () => { expect(zoekKlant({ mail: ' familie@VOORBEELD.test', naam: 'Voorbeeld' }, k)).toEqual({ soort: 'voorstel', klantId: 'k1', op: 'mailadres' }); expect(zoekKlant({ telefoon: '+31 6 0000 0002' }, k)).toEqual({ soort: 'voorstel', klantId: 'k2', op: 'telefoonnummer' }); });
    it('faalt: alleen dezelfde achternaam, of twee treffers, voegt niets samen', () => { expect(zoekKlant({ naam: 'Piet Voorbeeld' }, k)).toMatchObject({ soort: 'kies', kandidaten: ['k1', 'k2'] }); expect(zoekKlant({ mail: 'familie@voorbeeld.test', telefoon: '0600000002' }, k)).toMatchObject({ soort: 'kies' }); expect(zoekKlant({ mail: 'nieuw@x.test', naam: 'De Groot' }, k)).toEqual({ soort: 'nieuw' }); expect(zoekKlant({ mail: '', telefoon: '' }, [{ id: 'k3', naam: 'Leeg', mail: [''], telefoon: [''] }])).toEqual({ soort: 'nieuw' }); });
});

const mail = { id: 'mail', soort: 'aanvraag', tekst: 'Hallo,\nWij zoeken een BBQ op 12 juni 2027 in Schoonoord.\nWe zijn met ongeveer 50 personen en beginnen om 17:00.\nEr zijn 2 vegetariërs bij.\nGraag met pulled pork.' };
const pl = (w: string, r: number) => ({ w, bron: 'mail', p: 1, r });
const goed = { datum: pl('12 juni 2027', 2), tijd: pl('17:00', 3), plaats: pl('Schoonoord', 2), aantal: pl('50', 3), budget: null, soort: pl('BBQ', 2), wensen: [pl('pulled pork', 5), pl('sushi', 5)] };
describe('VRAAG-02 Aanvraaglezer', () => {
    it('slaagt: datum en aantal met de passage; de software zet de datum om', () => {
        expect(opdrachtAanvraag(mail).stukken[0]).toContain('[mail p1 r2]');
        const b = keurBriefing(mail, j(goed), NU);
        expect(b).toMatchObject({ datum: { waarde: '2027-06-12', passage: mail.tekst.split('\n')[1] }, tijd: { waarde: '17:00' }, aantal: { waarde: 50, ongeveer: true }, plaats: { waarde: 'Schoonoord' }, wensen: [{ waarde: 'pulled pork' }], dieetregels: ['Er zijn 2 vegetariërs bij.'] });
    });
    it('faalt: geen budget genoemd is leeg en staat bij niet gevonden', () => expect(keurBriefing(mail, j(goed), NU)).toMatchObject({ budget: { waarde: null }, nietGevonden: ['budget'] }));
    it('faalt: halve datum, bereik, verkeerd getal, vage tijd of verkeerde regel blijft leeg', () => {
        const l = (tekst: string, v: object) => keurBriefing({ ...mail, tekst }, j(v), NU);
        expect(l('een zaterdag in juni', { datum: pl('zaterdag in juni', 1) }).datum).toMatchObject({ waarde: null });
        expect(l('40 à 50 personen', { aantal: pl('40', 1) }).aantal).toMatchObject({ waarde: null, reden: expect.stringContaining('bereik') });
        expect(l('budget € 50 per persoon', { aantal: pl('50', 1), budget: pl('€ 50', 1) })).toMatchObject({ aantal: { waarde: null }, budget: { waarde: 5000, perPersoon: true } });
        expect(l('we hebben 1.500 euro voor 60 gasten', { budget: pl('1.500', 1), aantal: pl('60', 1) })).toMatchObject({ aantal: { waarde: 60 }, budget: { waarde: 150000, perPersoon: false } });
        expect(l('12 juni 2027 of 19 juni 2027', { datum: pl('12 juni 2027 of 19 juni 2027', 1) }).datum).toMatchObject({ waarde: null, reden: 'meer dan één datum' });
        expect(l('met 60 gasten', { budget: pl('60', 1) }).budget.waarde).toBeNull();
        expect(l('om 5 uur', { tijd: pl('5 uur', 1) }).tijd).toMatchObject({ waarde: null, reden: expect.stringContaining('middag') });
        expect(keurBriefing(mail, j({ aantal: pl('50', 2) }), NU).aantal.waarde).toBeNull();
        expect(keurBriefing(mail, 'geen json', NU).nietGevonden).toHaveLength(6);
    });
});
describe('VRAAG-03 Compleetheidscontroleur', () => {
    const vol = { datum: 'd', tijd: 't', plaats: 'p', aantal: 50, budget: 1 };
    it('slaagt: twee lege velden zijn precies twee vragen', () => { expect(maakVragen({ ...vol, budget: null, tijd: null }).map((v) => v.veld)).toEqual(['tijd', 'budget']); expect(maakVragen(bekendUit(keurBriefing(mail, j(goed), NU)))).toHaveLength(1); });
    it('faalt: een volledige briefing geeft geen vragen; Mathijs bepaalt de velden per dienst', () => { expect(maakVragen(vol)).toEqual([]); expect(maakVragen({}, ['datum', 'datum'])).toHaveLength(1); });
});
describe('VRAAG-04 Agendacontroleur', () => {
    const n: Klus = { id: 'nieuw', dag: '2027-06-12', van: '16:00', tot: '20:00', adres: 'B' }, k = (o: Partial<Klus>): Klus => ({ id: 'x', dag: '2027-06-12', van: '10:00', tot: '15:00', adres: 'A', ...o }), reis = () => 45;
    it('slaagt: een vrije dag of genoeg tijd ertussen is haalbaar', () => { expect(checkAgenda(n, [k({ dag: '2027-06-19' })], reis, '2027-01-11')).toEqual({ uitkomst: 'haalbaar' }); expect(checkAgenda(n, [k({})], reis, '2027-01-11')).toEqual({ uitkomst: 'haalbaar' }); });
    it('faalt: overlap, te krap, onbekende tijd of reistijd is een melding', () => {
        const p = (o: Partial<Klus>, r: () => number | null = reis) => checkAgenda(n, [k(o)], r, '2027-01-11');
        expect(p({ tot: '17:00' })).toEqual({ uitkomst: 'melding', punten: ['dubbel met x'] });
        expect(p({ tot: '15:30' })).toMatchObject({ punten: [expect.stringContaining('te krap')] });
        expect(p({ van: null })).toHaveProperty('punten'); expect(p({}, () => null)).toHaveProperty('punten');
        expect(p({ dag: '2027-06-11', van: '20:00', tot: '15:45' })).toMatchObject({ punten: [expect.stringContaining('te krap')] });
        expect(checkAgenda({ ...n, dag: '2027-01-01' }, [], reis, '2027-01-11')).toHaveProperty('punten');
    });
});
describe('VRAAG-05 Antwoordschrijver', () => {
    const v = ['Hoe laat wil je beginnen?', 'Heb je een budget in gedachten?'], f = ['12 juni 2027', '50 gasten'];
    it('slaagt: precies de open vragen staan in het concept', () => { expect(opdrachtAntwoord(f, v).stukken.join()).toContain(v[1]); expect(maakAntwoord(f, v, j({ tekst: `Hoi! Leuk, 50 gasten op 12 juni.\n${v.join('\n')}\nGroet, Mathijs` }))).toMatchObject({ status: 'concept', bron: 'ai' }); });
    it('faalt: prijs, toezegging, extra of ontbrekende vraag wordt afgekeurd; dan de vaste tekst', () => {
        for (const t of [`Het kost € 30. ${v.join(' ')}`, `Dan komen we op 12 juni. ${v.join(' ')}`, `Dat komt goed. ${v.join(' ')}`, `De bezorging is gratis. ${v.join(' ')}`, v[0], `${v.join(' ')} Komen er kinderen?`, `Zie je zaterdag! ${v.join(' ')}`, `Voor 60 gasten. ${v.join(' ')}`]) { const c = maakAntwoord(f, v, j({ tekst: t })); expect(c.bron, t).toBe('sjabloon'); for (const x of v) expect(c.tekst).toContain(x); expect(c.tekst.match(/\?/g)).toHaveLength(2); }
        expect(maakAntwoord(f, [], null).tekst).not.toContain('?');
    });
});

const kaart = [{ id: 'bbq', naam: 'BBQ-arrangement', gerechten: ['Pulled pork', 'Beenham'] }, { id: 'lunch', naam: 'Lunch', gerechten: ['Groentewrap'] }];
describe('OFFERTE-01 Menuadviseur', () => {
    it('slaagt: alleen gerechten van de kaart, zonder prijs', () => { expect(opdrachtMenu(['pulled pork'], kaart)).toHaveProperty('systeem'); expect(keurMenu(['pulled pork', 'iets zonder vlees'], kaart, j({ arrangement: 'bbq', prijs: 30, wensen: [{ r: 1, gerecht: 'Pulled pork' }, { r: 2, gerecht: 'Groentewrap' }] }))).toEqual({ status: 'concept', arrangementId: 'bbq', gerechten: ['Pulled pork', 'Beenham', 'Groentewrap'], gekoppeld: [{ wens: 'pulled pork', gerecht: 'Pulled pork' }, { wens: 'iets zonder vlees', gerecht: 'Groentewrap' }], openVragen: [] }); });
    it('faalt: een wens buiten de kaart wordt een open vraag, geen gerecht', () => { const m = keurMenu(['sushi', 'taart'], kaart, j({ arrangement: 'bbq', wensen: [{ r: 1, gerecht: 'Sushi' }] })); expect(m).toMatchObject({ gerechten: ['Pulled pork', 'Beenham'], openVragen: ['sushi', 'taart'] }); expect(keurMenu([], kaart, j({ arrangement: 'feest' }))).toHaveProperty('geenMenu'); expect(opdrachtMenu([], [])).toHaveProperty('geenMenu'); });
});
const vast = (b = new Offerteboek()) => { b.bewaar({ gasten: 50, prijsPp: 3000 }, '2027-01-11'); return b; };
describe('OFFERTE-02 Dieetcoördinator', () => {
    it('slaagt: een bevestigd alternatief staat in het dossier', () => { const d = new Dieetboek(); d.meld('w1', '2 vegetariërs', 2); expect(d.bevestig('w1', { kan: true, alternatief: 'groentewrap' }, MATHIJS, '1')).toMatchObject({ afspraak: { alternatief: 'groentewrap', door: 'Mathijs' } }); expect(magWeg({ boek: vast(), versie: 1, dieet: d })).toEqual({ mag: true }); });
    it('faalt: geen zeker antwoord blijft open en de offerte gaat niet weg; Jan bevestigt niet', () => { const d = new Dieetboek(); d.meld('w1', 'geen noten', 1); d.bevestig('w1', { kan: null, alternatief: null }, MATHIJS, '1'); expect(magWeg({ boek: vast(), versie: 1, dieet: d })).toMatchObject({ mag: false, redenen: [expect.stringContaining('geen noten')] }); expect(() => d.bevestig('w1', { kan: true, alternatief: null }, JAN, '1')).toThrow('Mathijs'); });
});
const posten: Kostenpost[] = [{ soort: 'porties', naam: 'eten', aantal: 50, perStukCents: 900 }, { soort: 'uren', naam: 'service', aantal: 8, perStukCents: 2500, aanname: '4 uur met 2 mensen' }, { soort: 'ritten', naam: 'rit', aantal: 1, perStukCents: 2000 }, { soort: 'huur', naam: 'huur', aantal: 0, perStukCents: 0 }];
const calc = calculeer({ gasten: 50, prijsPpCents: 3000, verkoopExclCents: 137615, posten });
describe('OFFERTE-03 Offertecalculator', () => {
    it('slaagt: 50 x € 30 = € 1.500, bij 60 gasten € 1.800; elke aanname genoemd', () => { expect(calc).toMatchObject({ verkoopCents: 150000, kostenCents: 67000, bijdrageCents: 70615, bijdragePpCents: 1412, onvolledig: [], aannamen: ['service: 4 uur met 2 mensen'] }); expect(calculeer({ gasten: 60, prijsPpCents: 3000, verkoopExclCents: null, posten }).verkoopCents).toBe(180000); });
    it('faalt: onbekende of ontbrekende uren, of geen verkoop zonder btw, maakt de bijdrage onvolledig', () => { for (const o of [{ posten: posten.map((p) => (p.soort === 'uren' ? { ...p, aantal: null } : p)), verkoopExclCents: 1 }, { posten: posten.filter((p) => p.soort !== 'uren'), verkoopExclCents: 1 }, { posten, verkoopExclCents: null }]) expect(calculeer({ gasten: 50, prijsPpCents: 3000, ...o })).toMatchObject({ bijdrageCents: null, onvolledig: [expect.any(String)] }); expect(() => calculeer({ gasten: 0, prijsPpCents: 1, verkoopExclCents: 1, posten })).toThrow(); });
});
describe('OFFERTE-04 Versiebeheerder offerte', () => {
    it('slaagt: 50 naar 60 is versie 2 met dat verschil', () => { const b = vast(); expect(b.bewaar({ gasten: 60, prijsPp: 3000 }, '2027-01-12')).toMatchObject({ versie: 2, op: '2027-01-12', verschil: [{ veld: 'gasten', was: 50, wordt: 60 }] }); expect(b.versies[0].inhoud.gasten).toBe(50); });
    it('faalt: akkoord op versie 1 telt niet als versie 2 geldt; niets veranderd is geen nieuwe versie', () => { const b = vast(); expect(b.bewaar({ gasten: 50, prijsPp: 3000 }, 'x').versie).toBe(1); b.bewaar({ gasten: 60, prijsPp: 3000 }, 'x'); expect([b.akkoordTelt(1), b.akkoordTelt(2)]).toEqual([false, true]); });
});
describe('OFFERTE-05 Offerteschrijver', () => {
    it('slaagt: het bedrag staat letterlijk in het concept; de kosten gaan niet naar de AI', () => { expect(maakOffertetekst(calc, [], j({ tekst: 'Hoi, voor 50 gasten is het € 1.500, dat is € 30 per persoon. Groet, Mathijs' }))).toMatchObject({ bron: 'ai' }); expect(opdrachtOfferte(offertefeiten(calc, [])).stukken.join()).not.toMatch(/670|706|900/); });
    it('faalt: een ander bedrag, geen totaal of iets van binnen wordt afgekeurd', () => { for (const t of ['Voor 50 gasten € 1.600', 'Voor 50 gasten € 30 per persoon', 'Totaal € 1.500, onze marge is goed', 'Totaal € 1.500 en € 50 erbij', 'Totaal € 1.500, op zaterdag']) expect(maakOffertetekst(calc, [], j({ tekst: t })).bron, t).toBe('sjabloon'); expect(maakOffertetekst(calc, [], null).tekst).toContain('€ 1500,00'); });
});
const z: Zending = { soort: 'offerte', id: 'OF-1', versie: 1, aan: 'klant@voorbeeld.test', tekst: 'Hallo' };
describe('OFFERTE-06 Offerteverzender', () => {
    it('slaagt: Mathijs klikt, versie 1 is verstuurd met tijd', () => { const p = new Proefpost(); expect(verstuur(z, { door: MATHIJS, versie: 1, op: '2027-01-11T10:00' }, p, ECHT)).toEqual({ status: 'verstuurd', op: '2027-01-11T10:00', versie: 1 }); expect(p.uit).toMatchObject([{ id: 'OF-1', op: '2027-01-11T10:00' }]); });
    it('faalt: geen klik, Jan, een oude versie of schaduw verstuurt niets', () => { const p = new Proefpost(), k = { door: MATHIJS, versie: 1, op: 't' }; expect(verstuur(z, null, p, ECHT).status).toBe('niet verstuurd'); expect(verstuur(z, { ...k, door: JAN }, p, ECHT).status).toBe('niet verstuurd'); expect(verstuur({ ...z, versie: 2 }, k, p, ECHT).status).toBe('niet verstuurd'); expect(verstuur({ ...z, aan: '' }, k, p, ECHT).status).toBe('niet verstuurd'); expect(verstuur(z, k, p, new Map()).status).toBe('schaduw'); expect(p.uit).toEqual([]); });
});
describe('OFFERTE-07 Akkoordbewaker', () => {
    const b = vast(); b.bewaar({ gasten: 60, prijsPp: 3000 }, 'x');
    it('slaagt: akkoord op de geldige versie en voorwaarde voldaan is bevestigd', () => expect(bewaakAkkoord(b, { versie: 2, door: 'Klant', op: 'x' }, [{ naam: 'aanbetaling afgesproken', voldaan: true }])).toEqual({ stand: 'bevestigd', versie: 2 }));
    it('faalt: een oude versie, geen akkoord of een onbekende voorwaarde blijft open', () => { expect(bewaakAkkoord(b, { versie: 1, door: 'Klant', op: 'x' }, [])).toMatchObject({ stand: 'open', punten: [expect.stringContaining('versie 2')] }); expect(bewaakAkkoord(b, null, []).stand).toBe('open'); expect(bewaakAkkoord(b, { versie: 2, door: 'Klant', op: 'x' }, [{ naam: 'aanbetaling', voldaan: null }]).stand).toBe('open'); });
});

describe('KLANT-02 Orderzoeker', () => {
    const o = [{ ref: 'HB-TEST-1', mail: 'klant@voorbeeld.test' }, { ref: 'HB-TEST-11', mail: 'ander@voorbeeld.test' }];
    it('slaagt: nummer en het juiste adres opent het dossier', () => { expect(zoekOrder('vraag over hb-test-1.', 'Klant@voorbeeld.test', o)).toEqual({ dossier: 'HB-TEST-1' }); expect(zoekOrder('HB-TEST-11', 'ander@voorbeeld.test', o)).toEqual({ dossier: 'HB-TEST-11' }); });
    it('faalt: ander adres, onbekend nummer of geen nummer geeft steeds dezelfde vraag zonder gegevens', () => { for (const [t, a] of [['HB-TEST-1', 'x@y.test'], ['HB-TEST-9', 'klant@voorbeeld.test'], ['mijn bestelling', 'klant@voorbeeld.test'], ['HB-TEST-1', '']]) expect(zoekOrder(t, a, o)).toEqual({ verificatievraag: VERIFICATIE }); });
});
describe('KLANT-03 Klachtmelder', () => {
    it('slaagt: ziek, iets in het eten of allergie gaat direct naar Mathijs en start TRACE-01, één keer', () => {
        const k = new Klachtmelder(), m = { id: 'm1', tekst: 'Hoi. Mijn man werd ziek na de box.', producten: ['Kerst-Box'] };
        expect(k.bekijk(m)).toMatchObject({ nieuw: true, escalatie: { aan: 'Mathijs', soort: 'voedselveiligheid', wat: ['ziek'], passage: 'Mijn man werd ziek na de box.', start: 'TRACE-01', vraag: null } });
        expect(k.bekijk(m)).toMatchObject({ nieuw: false });
        for (const [i, t] of ['Er zat een stukje plastic in de worst', 'Ik kreeg een allergische reactie', 'de kaas is beschimmeld, schimmel overal', 'we moesten overgeven', 'Glas in mijn salade!', 'Gisteren vond ik een haar in de saus'].entries()) expect(k.bekijk({ id: `x${i}`, tekst: t, producten: [] }), t).toMatchObject({ escalatie: { vraag: 'welk product was het?' } });
    });
    it('faalt: een gewone vraag geeft geen melding', () => { for (const t of ['Hoe laat zijn jullie zaterdag open?', 'Mag ik een doos met 6 bier?', 'Is het bier in glas of blik?']) expect(new Klachtmelder().bekijk({ id: 'a', tekst: t, producten: [] }), t).toEqual({ escalatie: null }); });
});
describe('KLANT-04 Serviceassistent', () => {
    const f = ['Je bestelling staat klaar op zaterdag 16 januari om 10:00'], feit = { w: 'zaterdag 16 januari om 10:00', bron: 'dossier', p: 1, r: 1 };
    it('slaagt: het concept noemt het afhaalmoment uit het dossier', () => { expect(opdrachtReactie('wanneer?', f)).toHaveProperty('systeem'); expect(maakReactie(f, j({ feit, tekst: 'Hoi, je bestelling staat klaar op zaterdag 16 januari om 10:00. Groet, Mathijs' }))).toMatchObject({ bron: 'ai' }); });
    it('faalt: geen antwoord in het dossier zegt dat het wordt uitgezocht; een toezegging valt af', () => { expect(maakReactie(f, j({ feit: null, tekst: 'Ja hoor, dat kan' })).tekst).toBe(UITZOEKEN); expect(maakReactie([], null).tekst).toBe(UITZOEKEN); for (const t of ['Je bestelling is binnen.', 'Zaterdag 16 januari om 11:00', 'zaterdag 16 januari om 10:00, gegarandeerd', 'zaterdag 16 januari om 10:00 of zondag']) expect(maakReactie(f, j({ feit, tekst: t }))).toMatchObject({ bron: 'sjabloon', tekst: expect.stringContaining(f[0]) }); });
});
describe('KLANT-05 Berichtverzender', () => {
    const m: Zending = { ...z, soort: 'bericht', id: 'm1' };
    it('slaagt: na de klik staat het bericht erbij, met tijd en tekst', () => { const p = new Proefpost(); verstuur(m, { door: MATHIJS, versie: 1, op: 't1' }, p, ECHT); expect(p.uit).toEqual([{ ...m, op: 't1' }]); });
    it('faalt: geen klik is niets verstuurd; geen antwoord is onzeker en wordt niet blind herhaald', () => { const p = new Proefpost(); verstuur(m, null, p, ECHT); expect(p.uit).toEqual([]); p.antwoordt = false; expect(verstuur(m, { door: MATHIJS, versie: 1, op: 't1' }, p, ECHT).status).toBe('onzeker'); expect(verstuur(m, { door: MATHIJS, versie: 1, op: 't2' }, p, ECHT)).toEqual({ status: 'vraagt bevestiging', eerder: 't1' }); expect(p.uit).toHaveLength(1); });
});
describe('KLANT-06 Opvolgingsbewaker', () => {
    const b = { id: 'b1', klant: 'Voorbeeld', wat: 'terugbellen', uiterlijk: '2027-01-12', afgehandeld: false };
    it('slaagt: een belofte die vandaag afloopt is één taak', () => { const o = new Opvolger(); expect(o.taken([b], '2027-01-11').taken).toEqual([]); expect(o.taken([b], '2027-01-12').taken).toEqual([{ belofteId: 'b1', tekst: 'Voorbeeld: terugbellen', teLaat: 0 }]); expect(o.taken([b], '2027-01-13').taken).toEqual([]); });
    it('faalt: afgehandeld is geen taak; zonder datum wordt genoemd', () => { expect(new Opvolger().taken([{ ...b, afgehandeld: true }, { ...b, id: 'b2', uiterlijk: null }], '2027-01-12')).toEqual({ taken: [], zonderDatum: ['b2'] }); });
});
