/** Onderdeel 3, blok D2 en D3: BEZET, RIT, SERVICE en UITFACT. Alles verzonnen. */
import { describe, expect, it } from 'vitest';
import { MATHIJS, type Persoon } from './basis';
import { controleerRetour, legUrenVast, maakPaklijst, maakRooster, planMaterieel, planRit, planUren, reageer, verdeelBakken, vertrekcontrole, vinkAf, wijzigDienst, type Conceptdienst, type Dienst, type Kracht, type Laadregel, type Werkblok } from './planning';
import { afrondHerinneringen, beslisRestant, legMeerwerkVast, legRestantVast, maakDraaiboek, sluitEvent, uitgiftekaart, type Meerwerk } from './service';
import { maakConceptfactuur, maakHerinnering, meerwerkregels, nacalculeer, openTermijn, opdrachtHerinnering, type OpenFactuur } from './uitfact';
import { Proefpost, verstuur, type Zending } from './verzend';

const JAN: Persoon = { naam: 'Jan', rol: 'medewerker' }, j = (o: unknown) => JSON.stringify(o);

describe('BEZET-01 Urenplanner', () => {
    const b = (o: Partial<Werkblok> = {}): Werkblok => ({ id: 'b', fase: 'service', rol: 'service', van: '17:00', tot: '21:00', mensen: 2, ...o });
    it('slaagt: 4 uur met 2 mensen is 8 uur; fases apart', () => expect(planUren([b(), b({ fase: 'afbouw', van: '23:00', tot: '00:30', mensen: 1 }), b()])).toEqual({ regels: [{ rol: 'service', fase: 'service', minuten: 960 }, { rol: 'service', fase: 'afbouw', minuten: 90 }], open: [] }));
    it('faalt: een blok zonder rol is een open punt', () => expect(planUren([b({ rol: null }), b({ mensen: null }), b({ tot: null })])).toEqual({ regels: [], open: ['b: rol ontbreekt', 'b: aantal mensen ontbreekt', 'b: tijd ontbreekt'] }));
});
describe('BEZET-02 Roostermaker', () => {
    const dag = '2027-06-12', d = (id: string, rol: string, van = '12:00', tot = '18:00'): Dienst => ({ id, dag, van, tot, rol }), k = (naam: string, rollen: string[]): Kracht => ({ naam, rollen, beschikbaar: [{ dag, van: '08:00', tot: '23:00' }] });
    it('slaagt: genoeg mensen geeft een rooster zonder gaten, ook als de eerste keuze niet past', () => { const r = maakRooster([d('event', 'event'), d('winkel', 'winkel')], [k('Mathijs', ['event', 'winkel']), k('Jan', ['winkel'])]); expect(r).toMatchObject({ status: 'concept', gaten: [] }); expect(r.verdeling).toContainEqual({ dienstId: 'winkel', naam: 'Jan' }); expect(maakRooster([d('a', 'winkel', '08:00', '12:00'), d('b', 'winkel')], [k('Jan', ['winkel'])]).gaten).toEqual([]); });
    it('faalt: te weinig mensen toont het gat en vult niets in', () => { const r = maakRooster([d('a', 'winkel'), d('b', 'winkel'), d('c', 'afbouw')], [k('Jan', ['winkel'])]); expect(r.verdeling).toHaveLength(1); expect(r.gaten).toHaveLength(2); expect(maakRooster([d('n', 'winkel', '20:00', '01:00')], [k('Jan', ['winkel'])]).gaten).toHaveLength(1); });
});
describe('BEZET-03 Materieelplanner', () => {
    const o = { van: '2027-06-12', tot: '2027-06-13', opdracht: 'Event A' };
    it('slaagt: vrij materieel is een voorstel zonder conflict', () => expect(planMaterieel([{ stuk: 'aanhanger', aantal: 1 }], o, { aanhanger: 1 }, [{ stuk: 'aanhanger', aantal: 1, opdracht: 'B', van: '2027-06-14', tot: '2027-06-14' }])).toEqual({ voorstel: [{ stuk: 'aanhanger', aantal: 1, ...o }], conflicten: [], onbekend: [] }));
    it('faalt: al ingepland is een conflict; onbekend bezit is een vraag', () => { expect(planMaterieel([{ stuk: 'aanhanger', aantal: 1 }], o, { aanhanger: 1 }, [{ stuk: 'aanhanger', aantal: 1, opdracht: 'B', van: '2027-06-13', tot: '2027-06-14' }])).toMatchObject({ voorstel: [], conflicten: ['aanhanger: nodig 1, vrij 0 (ingepland bij B)'] }); expect(planMaterieel([{ stuk: 'tent', aantal: 1 }], o, {}, [])).toMatchObject({ voorstel: [], onbekend: [expect.any(String)] }); expect(planMaterieel([{ stuk: 'bak', aantal: 2 }, { stuk: 'bak', aantal: 2 }], o, { bak: 3 }, []).conflicten).toHaveLength(1); });
});
describe('BEZET-04 Dienstbevestiger', () => {
    const d: Conceptdienst = { dienstId: 'za', versie: 1, naam: 'Jan', stand: 'concept', op: null };
    it('slaagt: Jan tikt ja en de dienst is bevestigd', () => expect(reageer(d, { door: JAN, versie: 1, antwoord: 'ja', op: 't' })).toMatchObject({ stand: 'bevestigd', op: 't' }));
    it('faalt: geen reactie blijft concept; een ander of een oude versie telt niet', () => { expect(d.stand).toBe('concept'); expect(reageer(d, { door: JAN, versie: 1, antwoord: 'nee', op: 't' }).stand).toBe('geweigerd'); expect(() => reageer(d, { door: MATHIJS, versie: 1, antwoord: 'ja', op: 't' })).toThrow('iemand anders'); const n = wijzigDienst({ ...d, stand: 'bevestigd' }); expect(n).toMatchObject({ stand: 'concept', versie: 2 }); expect(() => reageer(n, { door: JAN, versie: 1, antwoord: 'ja', op: 't' })).toThrow('veranderd'); });
});
describe('BEZET-05 Urenregistrator', () => {
    const u = { naam: 'Jan', dienstId: 'za', start: '13:00', pauze: 30, einde: '19:30' };
    it('slaagt: 13:00 tot 19:30 met 30 minuten pauze is 6 uur', () => { expect(legUrenVast(u)).toMatchObject({ minuten: 360 }); expect(legUrenVast({ ...u, einde: '01:00', eindeVolgendeDag: true })).toMatchObject({ minuten: 690 }); });
    it('faalt: einde voor de start, geen pauze ingevuld of een te lange pauze wordt geweigerd', () => { for (const o of [{ einde: '12:00' }, { einde: '13:00' }, { pauze: null }, { pauze: 400 }, { start: null }, { einde: '25:00' }, { einde: '14:00', eindeVolgendeDag: true }]) expect(legUrenVast({ ...u, ...o })).toHaveProperty('geweigerd'); });
});

const norm = { 'Pulled pork': [{ zone: 'eten' as const, wat: 'pulled pork', perGast: 150, eenheid: 'g' }, { zone: 'servies' as const, wat: 'bord', perGast: 1.1, eenheid: 'st' }], Worst: [{ zone: 'servies' as const, wat: 'bord', perGast: 1, eenheid: 'st' }] };
describe('RIT-01 Paklijstmaker', () => {
    const o = { menuBevestigd: true, gerechten: ['Pulled pork', 'Worst'], gasten: 50 as number | null, recepten: norm, vast: [{ zone: 'materiaal' as const, wat: 'Yoder', aantal: 1, eenheid: 'st' }, { zone: 'saus' as const, wat: 'BBQ-saus', aantal: 3, eenheid: 'l' }] };
    it('slaagt: per zone, met aantallen uit het recept', () => expect(maakPaklijst(o)).toMatchObject({ regels: [{ zone: 'eten', aantal: 7500 }, { zone: 'saus' }, { zone: 'materiaal' }, { zone: 'servies', aantal: 105 }] }));
    it('faalt: zonder recept staat er een vraagteken; zonder bevestigd menu geen lijst', () => { expect(maakPaklijst({ ...o, gerechten: ['Zalm'], vast: [] })).toEqual({ regels: [{ zone: 'eten', wat: 'Zalm', aantal: null, eenheid: '?', waarom: 'geen recept' }] }); expect(maakPaklijst({ ...o, menuBevestigd: false })).toHaveProperty('wacht'); expect(maakPaklijst({ ...o, gasten: null })).toHaveProperty('wacht'); });
});
describe('RIT-02 Bakkenplanner', () => {
    const b = [{ id: 'A', inhoudGram: 5000 }, { id: 'B', inhoudGram: 3000 }, { id: 'C', inhoudGram: null }];
    it('slaagt: pulled pork voor 50 past in 2 bakken', () => expect(verdeelBakken([{ product: 'pp', gram: 7500 }], b)).toEqual({ indeling: [{ bak: 'A', product: 'pp', gram: 5000 }, { bak: 'B', product: 'pp', gram: 2500 }], past_niet: [], zonderInhoud: ['C'] }));
    it('faalt: wat niet past is een open punt', () => { expect(verdeelBakken([{ product: 'pp', gram: 9000 }], b).past_niet).toEqual([{ product: 'pp', gram: 1000 }]); expect(verdeelBakken([{ product: 'pp', gram: 2000 }], b).indeling).toEqual([{ bak: 'B', product: 'pp', gram: 2000 }]); });
});
describe('RIT-03 Ritplanner', () => {
    const o = { start: 'winkel', stops: [{ adres: 'event', om: '15:30', losMinuten: null }], margeMinuten: 15 as number | null, reistijd: () => 45 as number | null };
    it('slaagt: vertrek 14:30 voor opbouw 15:30, met marge', () => { expect(planRit(o)).toMatchObject({ vertrek: '14:30', marge: 15, stops: [{ aankomst: '15:15' }], teLaat: [] }); expect(planRit({ ...o, stops: [{ adres: 'b', om: '16:00', losMinuten: 0 }, { adres: 'a', om: '15:30', losMinuten: 30 }] })).toMatchObject({ vertrek: '14:30', stops: [{ adres: 'a' }, { adres: 'b', aankomst: '16:30' }], teLaat: ['b: 30 minuten te laat'] }); });
    it('faalt: zonder bevestigde reistijd of marge is er geen vertrektijd', () => { expect(planRit({ ...o, reistijd: () => null })).toHaveProperty('geenVertrektijd'); expect(planRit({ ...o, margeMinuten: null })).toEqual({ geenVertrektijd: ['welke marge wil je?'] }); expect(planRit({ ...o, stops: [] })).toHaveProperty('geenVertrektijd'); });
});
describe('RIT-04 Laadcontroleur', () => {
    const l: Laadregel[] = ['eten', 'saus', 'materiaal', 'servies'].map((x) => ({ id: x, wat: x, geladen: null })), alles = l.reduce((s, r) => vinkAf(s, r.id, 'Jan', 't'), l);
    it('slaagt: alles afgevinkt is klaar', () => expect(vertrekcontrole(alles)).toMatchObject({ klaar: true, ontbreekt: [] }));
    it('faalt: één regel niet afgevinkt staat bovenaan; een lege lijst is niet klaar', () => { const v = vertrekcontrole(['eten', 'saus', 'materiaal'].reduce((s, id) => vinkAf(s, id, 'Jan', 't'), l)); expect(v).toMatchObject({ klaar: false, ontbreekt: ['servies'] }); expect(v.lijst[0].id).toBe('servies'); expect(vertrekcontrole([]).klaar).toBe(false); });
});
describe('RIT-05 Retourcontroleur materieel', () => {
    const mee = [{ stuk: 'bak', aantal: 3, schoonmaken: true }, { stuk: 'kleed', aantal: 1, schoonmaken: false }];
    it('slaagt: alles terug laat alleen schoonmaak over', () => expect(controleerRetour('E', mee, [{ stuk: 'bak', terug: 3, kapot: 0, weg: 0 }, { stuk: 'kleed', terug: 1, kapot: 0, weg: 0 }])).toEqual({ event: 'E', vermist: [], kapot: [], schoonmaak: [{ stuk: 'bak', aantal: 3 }], nogTikken: [] }));
    it('faalt: een ontbrekende bak is vermist bij het event; niet getikt is niet goed', () => { expect(controleerRetour('E', mee, [{ stuk: 'bak', terug: 2, kapot: 0, weg: 0 }])).toMatchObject({ event: 'E', vermist: [{ stuk: 'bak', aantal: 1 }], nogTikken: ['kleed'] }); expect(controleerRetour('E', mee, [{ stuk: 'bak', terug: 1, kapot: 1, weg: 1 }])).toMatchObject({ vermist: [{ aantal: 1 }], kapot: [{ aantal: 1 }] }); expect(controleerRetour('E', mee, [{ stuk: 'bak', terug: 4, kapot: 0, weg: 0 }]).nogTikken).toHaveLength(2); });
});

describe('SERVICE-01 Draaiboekmaker', () => {
    const o = { event: 'E', bevestigd: true, begin: '17:00' as string | null, opbouw: { minuten: 90 as number | null, wie: 'Mathijs' as string | null }, rondes: [{ naam: 'ronde 2', naMinuten: 45 as number | null, wie: 'Jan' as string | null }, { naam: 'ronde 1', naMinuten: 0, wie: 'Jan' }], afbouw: { om: '21:00' as string | null, wie: 'Jan' as string | null } };
    it('slaagt: opbouw 15:30, eerste ronde 17:00, met namen', () => expect(maakDraaiboek(o)).toEqual({ event: 'E', open: [], blokken: [{ van: '15:30', tot: '17:00', wat: 'opbouw', wie: 'Mathijs' }, { van: '17:00', tot: null, wat: 'ronde 1', wie: 'Jan' }, { van: '17:45', tot: null, wat: 'ronde 2', wie: 'Jan' }, { van: '21:00', tot: null, wat: 'afbouw', wie: 'Jan' }] }));
    it('faalt: zonder begintijd geen draaiboek; een naam die mist staat open', () => { expect(maakDraaiboek({ ...o, begin: null })).toHaveProperty('geenDraaiboek'); expect(maakDraaiboek({ ...o, bevestigd: false })).toHaveProperty('geenDraaiboek'); expect(maakDraaiboek({ ...o, opbouw: { minuten: null, wie: 'x' } })).toHaveProperty('geenDraaiboek'); expect(maakDraaiboek({ ...o, opbouw: { minuten: 90, wie: null }, afbouw: { om: null, wie: null } })).toMatchObject({ open: ['afbouw: hoe laat?', 'opbouw: wie doet dit?'] }); });
});
describe('SERVICE-02 Uitgifteplanner', () => {
    const r = (nr: number, o = {}) => ({ nr, gerecht: 'g', aantal: 50 as number | null, afwijkend: [{ wat: 'vegetarisch', aantal: 2 }], uitgegeven: false, ...o });
    it('slaagt: alleen de eerstvolgende ronde, afwijkend apart', () => expect(uitgiftekaart([r(3), r(1, { uitgegeven: true }), r(2)])).toEqual({ ronde: { nr: 2, gerecht: 'g', aantal: 50, gewoon: 48, afwijkend: [{ wat: 'vegetarisch', aantal: 2 }] }, open: [] }));
    it('faalt: een ronde zonder aantal is een open punt', () => { expect(uitgiftekaart([r(1, { aantal: null })])).toEqual({ ronde: null, open: [expect.stringContaining('ronde 1')] }); expect(uitgiftekaart([r(1, { aantal: 1 })]).ronde).toBeNull(); });
});
const mw = (o = {}) => legMeerwerkVast({ id: 'm1', wat: '10 extra gasten', aantal: 10, prijsCents: 3000, akkoordVan: 'de opdrachtgever', op: 't', door: 'Jan', ...o });
describe('SERVICE-03 Meerwerkregistrator', () => {
    it('slaagt: aantal, prijs en akkoord is vastgelegd', () => expect(mw()).toMatchObject({ factureerbaar: true, akkoord: { van: 'de opdrachtgever' } }));
    it('faalt: zonder akkoord niet factureerbaar; zonder prijs of aantal niet opgeslagen', () => { expect(mw({ akkoordVan: ' ' })).toMatchObject({ factureerbaar: false, akkoord: null }); expect(mw({ prijsCents: null })).toHaveProperty('nietOpgeslagen'); expect(mw({ aantal: 0 })).toHaveProperty('nietOpgeslagen'); });
});
describe('SERVICE-04 Restantregistrator', () => {
    it('slaagt: met partij op de lijst, zonder vrijgave', () => expect(legRestantVast({ product: 'pp', gram: 3000, partij: 'PP-01' })).toEqual({ product: 'pp', gram: 3000, partij: 'PP-01', herleidbaar: true, besluit: null, verkoopbaar: false }));
    it('faalt: zonder partij niet te herleiden; alleen Mathijs beslist', () => { const r = legRestantVast({ product: 'pp', gram: 3000, partij: '' }); expect(r).toMatchObject({ partij: null, herleidbaar: false }); expect(legRestantVast({ product: 'pp', gram: null, partij: 'x' })).toHaveProperty('nietOpgeslagen'); if ('product' in r) { expect(() => beslisRestant(r, 'weg', JAN, 't')).toThrow('Mathijs'); expect(beslisRestant(r, 'weg', MATHIJS, 't')).toMatchObject({ besluit: { wat: 'weg' }, verkoopbaar: false }); } });
});
describe('SERVICE-05 Eventafsluiter', () => {
    const i = { event: 'E', geleverd: '50 porties', incidenten: [], afspraken: [], openPunten: ['bak vermist', ' bak vermist '] };
    it('slaagt: een afgerond event geeft een verslag en 1 taak', () => expect(sluitEvent(i, MATHIJS, 't')).toMatchObject({ door: 'Mathijs', taken: [{ event: 'E', tekst: 'bak vermist' }] }));
    it('faalt: niet afgerond geeft na een dag één herinnering; Jan rondt niet af', () => { const e = [{ event: 'E', dag: '2027-06-12', afgerond: false }, { event: 'F', dag: '2027-06-12', afgerond: true }]; expect(afrondHerinneringen(e, '2027-06-12')).toEqual([]); expect(afrondHerinneringen(e, '2027-06-13')).toHaveLength(1); expect(afrondHerinneringen(e, '2027-06-14', ['E'])).toEqual([]); expect(() => sluitEvent(i, JAN, 't')).toThrow('Mathijs'); expect(() => sluitEvent({ ...i, geleverd: '' }, MATHIJS, 't')).toThrow('geleverd'); });
});

describe('UITFACT-01 Termijncontroleur', () => {
    const o = { afgesprokenCents: 180000 as number | null, termijnen: [{ naam: 'aanbetaling', cents: 50000, bereikt: true }, { naam: 'na afloop', cents: 130000, bereikt: true }], gefactureerd: [{ nr: 'F1', cents: 50000 }, { nr: 'F1', cents: 50000 }] };
    it('slaagt: € 1.800 min € 500 is € 1.300 open', () => { expect(openTermijn(o)).toEqual({ openCents: 130000, nuCents: 130000, melding: null }); expect(openTermijn({ ...o, termijnen: [o.termijnen[0], { ...o.termijnen[1], bereikt: false }] })).toMatchObject({ openCents: 130000, nuCents: 0 }); });
    it('faalt: zonder betaalafspraak geen termijn maar een vraag; te veel wordt gemeld', () => { expect(openTermijn({ ...o, termijnen: null })).toEqual({ vraag: 'wat is de betaalafspraak?' }); expect(openTermijn({ ...o, afgesprokenCents: null })).toHaveProperty('vraag'); expect(openTermijn({ ...o, afgesprokenCents: 170000 })).toHaveProperty('vraag'); expect(openTermijn({ ...o, gefactureerd: [{ nr: 'F2', cents: 190000 }] })).toMatchObject({ nuCents: 0, melding: expect.stringContaining('te veel') }); });
});
describe('UITFACT-02 Meerwerkcontroleur', () => {
    it('slaagt: meerwerk met akkoord is één regel van € 300', () => { const { regels } = meerwerkregels([mw() as Meerwerk, mw() as Meerwerk]); expect(regels).toHaveLength(1); expect(regels[0].aantal * regels[0].prijsInclCents).toBe(30000); expect(regels[0].btwPct).toBeNull(); });
    it('faalt: zonder akkoord geen regel; al gefactureerd niet nog eens', () => { expect(meerwerkregels([mw({ akkoordVan: null }) as Meerwerk])).toEqual({ regels: [], erbuiten: [expect.stringContaining('geen akkoord')] }); expect(meerwerkregels([mw() as Meerwerk], ['m1']).regels).toEqual([]); });
});
describe('UITFACT-03 Verkoopfactuurmaker', () => {
    const r = { id: 'r', omschrijving: 'BBQ', aantal: 60, prijsInclCents: 3000, btwPct: 9 as number | null }, o = { regels: [r], aanbetaling: { nr: 'F1', delen: [{ cents: 50000, btwPct: 9 as number | null }] }, datum: '2027-06-13' };
    it('slaagt: € 1.800 min € 500 is het restbedrag, zonder nummer', () => { expect(maakConceptfactuur(o)).toMatchObject({ status: 'concept', nummer: null, totaalCents: 180000, aanbetalingCents: 50000, restCents: 130000, btw: [{ pct: 9, inclCents: 130000, btwCents: 10734 }] }); expect(maakConceptfactuur({ ...o, regels: [r, { ...r, aantal: 1, prijsInclCents: 12100, btwPct: 21 }] })).toMatchObject({ btw: [{ pct: 9 }, { pct: 21, btwCents: 2100 }] }); });
    it('faalt: een regel of aanbetaling zonder (bekend) btw-tarief geeft geen concept', () => { for (const x of [{ regels: [{ ...r, btwPct: null }] }, { regels: [{ ...r, btwPct: 19 }] }, { regels: [] }, { aanbetaling: { nr: 'F1', delen: [{ cents: 1, btwPct: null }] } }]) expect(maakConceptfactuur({ ...o, ...x })).toHaveProperty('geenConcept'); });
});
describe('UITFACT-04 Factuurverzender', () => {
    const z: Zending = { soort: 'factuur', id: 'F-TEST-2', versie: 1, aan: 'k@voorbeeld.test', tekst: 'Factuur' }, E = new Map([['klantpost', 'echt' as const]]), k = { door: MATHIJS, versie: 1, op: 't1' };
    it('slaagt: na de klik verstuurd met tijd en nummer', () => { const p = new Proefpost(); expect(verstuur(z, k, p, E).status).toBe('verstuurd'); expect(p.uit).toMatchObject([{ id: 'F-TEST-2', op: 't1' }]); });
    it('faalt: een tweede klik verstuurt niet zonder bevestiging', () => { const p = new Proefpost(); verstuur(z, k, p, E); expect(verstuur(z, { ...k, op: 't2' }, p, E)).toEqual({ status: 'vraagt bevestiging', eerder: 't1' }); expect(p.uit).toHaveLength(1); expect(verstuur(z, { ...k, op: 't3', nogEens: true }, p, E).status).toBe('verstuurd'); expect(p.uit).toHaveLength(2); });
});
describe('UITFACT-05 Nacalculator', () => {
    const v = { posten: { verkoop: 165138, verbruik: 54000, uren: 20000, rit: 2000, schade: 0 }, gasten: 60 };
    it('slaagt: alle posten bekend geeft een resultaat per opdracht en per gast', () => expect(nacalculeer(v, { posten: { ...v.posten, uren: 26000, schade: 1000 }, gasten: 60 })).toMatchObject({ verwacht: { bijdrageCents: 89138 }, werkelijk: { stand: 'compleet', bijdrageCents: 82138, perGastCents: 1369 }, verschilCents: -7000 }));
    it('faalt: geen urenstaat is onvolledig, niet nul', () => expect(nacalculeer(v, { posten: { ...v.posten, uren: null }, gasten: null })).toMatchObject({ werkelijk: { stand: 'onvolledig', bijdrageCents: null, onbekend: ['uren', 'aantal gasten'] }, verschilCents: null }));
});
describe('UITFACT-06 Herinneringsschrijver', () => {
    const f: OpenFactuur = { nr: 'F-TEST-2', klant: 'Voorbeeld', openCents: 130000, status: 'verzonden', vervaldatum: '2027-01-03', geschil: false }, nu = '2027-01-11';
    it('slaagt: 8 dagen na de vervaldatum is er een concept', () => { expect((opdrachtHerinnering(f, nu) as { stukken: string[] }).stukken[0]).toContain('Dagen voorbij: 8'); expect(maakHerinnering(f, nu, j({ tekst: 'Hoi! Factuur F-TEST-2 van € 1.300 staat sinds 3 januari open. Groet, Mathijs' }))).toMatchObject({ status: 'concept', bron: 'ai' }); });
    it('faalt: een klacht, onbekend, niet vervallen of nooit verstuurd geeft geen concept', () => { for (const o of [{ geschil: true }, { geschil: null }, { vervaldatum: '2027-01-11' }, { status: 'concept' }, { openCents: 0 }]) { expect(maakHerinnering({ ...f, ...o }, nu, null)).toHaveProperty('geenConcept'); expect(opdrachtHerinnering({ ...f, ...o }, nu)).toHaveProperty('geenConcept'); } });
    it('faalt: dreigen, een ander bedrag of geen nummer wordt de vaste tekst', () => { for (const t of ['F-TEST-2: anders komt er incasso', 'F-TEST-2 van € 1.400', 'Je factuur staat open']) expect(maakHerinnering(f, nu, j({ tekst: t }))).toMatchObject({ bron: 'sjabloon', tekst: expect.stringContaining('F-TEST-2') }); });
});
