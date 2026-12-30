import { describe, expect, it } from 'vitest';
import { geldendeBonnen } from './bonnen';
import { factuurbord, type Bordkaart } from './factuurbord';
import { kantoorTaken } from './lijst';
import { bouwStand, kamerzin, voorJou, type Bronnen, type KetenRij, type OpdrachtRij } from './stand';

const NU = new Date('2026-12-21T06:00:00Z');
const uur = (n: number) => new Date(NU.getTime() - n * 3_600_000).toISOString();
const bon = (id: string, kamer: string, wie: string, status: OpdrachtRij['status'], uren: number, o: Partial<OpdrachtRij> = {}): OpdrachtRij =>
    ({ id, keten_id: 'k', kamer, wie, onderwerp: 'Proefbrouwer 1', status, kosten_cents: null, fout: null, created_at: uur(uren), updated_at: uur(uren), ...o });
const keten = (id: string, o: Partial<KetenRij> = {}): KetenRij => ({ id, soort: 'twijfel', titel: `Mail ${id}`, status: 'wacht_op_jou', proef: false, created_at: uur(10), ...o });
const leeg = (x: Partial<Bronnen> = {}): Bronnen => ({
    nu: NU, opdrachten: null, ketens: [], bolletjes: [], keuzes: [], wachtendOpJou: 0, kosten: { vandaagEur: 0, veertienEur: 0, perKetting: [] },
    teUitpakken: 0, paspoorten: [], studioFotos: [], concepten: [], bron: 'live', ...x,
});
const kamer = (slug: string, x: Partial<Bronnen>) => bouwStand(leeg(x)).kamers.find((k) => k.slug === slug)!;

describe('1. echte vragen blijven zichtbaar', () => {
    const poort = bon('p', 'secretariaat', 'poortwachter', 'klaar', 2, { keten_id: 'd' });
    it('een werkbon bij het Secretariaat verbergt een echte twijfelvraag niet', () => {
        const k = kamer('secretariaat', { opdrachten: [poort], ketens: [keten('echt'), keten('d', { soort: 'drank' })] });
        expect([k.lampje, kamerzin(k), k.bord.map((r) => r.id)]).toEqual(['wacht_op_jou', 'Wacht op jou · 1', ['echt', 'p']]);
    });
    it('een ketting met een bon staat er één keer; proef blijft proef', () => {
        const k = kamer('secretariaat', { opdrachten: [poort], ketens: [keten('a', { proef: true }), keten('d', { soort: 'drank', proef: true })] });
        expect([k.lampje, k.bord.map((r) => r.id)]).toEqual(['proef', ['p', 'a']].map((x) => (Array.isArray(x) ? expect.arrayContaining(x) : x)));
        expect(k.bord).toHaveLength(2);
    });
    it('een gestopte drankketting (telt niet op) valt niet weg achter de bon van een andere', () => {
        const k = kamer('factuur-prijs', { opdrachten: [bon('m', 'factuur-prijs', 'manager', 'klaar', 2)], ketens: [keten('k', { soort: 'drank' }), keten('stop', { soort: 'drank', status: 'fout' })] });
        expect([k.lampje, k.bord[0].id]).toEqual(['vast', 'stop']);
    });
    it('nee gezegd is afgehandeld, niet "aan het werk"', () => expect(kamer('secretariaat', { ketens: [keten('n', { status: 'afgewezen' })] }).lampje).toBe('klaar'));
    it('het penthouse noemt ook vragen buiten het lijstje van vandaag, met hetzelfde getal als Mijn lijstje', () => {
        const b = leeg({ ketens: [keten('a'), keten('b'), keten('c'), keten('p', { proef: true })], keuzes: [{ vraag: 'a', gekozen: null }] });
        expect(voorJou(bouwStand(b).penthouse)).toEqual({ zin: '1 keuze en 2 vragen voor later', href: '/kantoor/vandaag' });
        expect(kantoorTaken(b).map((t) => t.titel)).toContain('Nog 2 vragen van het kantoor');
        expect(voorJou(bouwStand(leeg({ ketens: [keten('a')] })).penthouse)).toEqual({ zin: '1 vraag voor later', href: '/kantoor/ruimte/penthouse#team' });
        expect(voorJou(bouwStand(leeg({ ketens: [keten('p', { proef: true })] })).penthouse).zin).toBeNull();
    });
});

describe('2. werkbonnen gaan dicht', () => {
    const drank = [keten('k', { soort: 'drank' })];
    it('de manager van Factuur & prijs is klaar als de keurder goedkeurde, en vast als die afkeurde', () => {
        const m = bon('m', 'factuur-prijs', 'manager', 'bezig', 3);
        const goed = kamer('factuur-prijs', { ketens: drank, opdrachten: [m, bon('f', 'factuur-prijs', 'factuurkeurder', 'klaar', 3)] });
        expect([goed.lampje, goed.lopend, goed.manager.status]).toEqual(['klaar', 0, 'klaar']);
        const slecht = kamer('factuur-prijs', { ketens: drank, opdrachten: [m, bon('f', 'factuur-prijs', 'factuurkeurder', 'vast', 3, { fout: 'geen mooie prijs' })] });
        expect([slecht.lampje, slecht.tel.vast, slecht.reviewer.zin]).toEqual(['vast', 1, 'geen mooie prijs']);
    });
    it('zonder oordeel van de keurder blijft hij aan het werk; het oordeel van een andere ketting telt niet', () => {
        expect(kamer('factuur-prijs', { ketens: drank, opdrachten: [bon('m', 'factuur-prijs', 'manager', 'bezig', 1), bon('f', 'factuur-prijs', 'factuurkeurder', 'klaar', 0.5, { keten_id: 'ander' })] }).lampje).toBe('bezig');
    });
    it('na Klaar wacht de oude ontvangstbon niet meer; een andere levering nog wel', () => {
        const oud = bon('o', 'ontvangst', 'manager', 'wacht_op_jou', 30), na = bon('n', 'ontvangst', 'manager', 'klaar', 1);
        const k = kamer('ontvangst', { ketens: drank, opdrachten: [na, oud] });
        expect([k.lampje, k.bord.map((r) => r.id)]).toEqual(['klaar', ['n']]);
        const twee = kamer('ontvangst', { ketens: [...drank, keten('k2', { soort: 'drank' })], opdrachten: [na, oud, bon('o2', 'ontvangst', 'manager', 'wacht_op_jou', 30, { keten_id: 'k2' })] });
        expect([twee.lampje, twee.tel.wacht_op_jou]).toEqual(['wacht_op_jou', 1]);
    });
    it('een ontvangstbon van weken oud zonder Klaar blijft op jou wachten', () => {
        expect(kamer('ontvangst', { ketens: drank, opdrachten: [bon('o', 'ontvangst', 'manager', 'wacht_op_jou', 500)] }).lampje).toBe('wacht_op_jou');
    });
    it('bezig sinds gisteren is niet meer aan het werk, en ook niet klaar', () => {
        const k = kamer('bierkenner', { opdrachten: [bon('x', 'bierkenner', 'smaakschrijver', 'bezig', 30, { keten_id: null })] });
        expect([k.lampje, k.lopend, k.oudeFout, k.bord[0].status, k.agents.find((a) => a.id === 'smaakschrijver')!.zin]).toEqual(['vrij', 0, true, 'vast', 'Begonnen, maar niet afgemaakt.']);
    });
    it('kosten en de kelder tellen alle bonnen, ook wat vervangen is; de invoer blijft gelijk', () => {
        const ops = [bon('a', 'bierkenner', 'feitenzoeker', 'vast', 5, { keten_id: null, kosten_cents: 4 }), bon('b', 'bierkenner', 'feitenzoeker', 'klaar', 4, { keten_id: null, kosten_cents: 3 })];
        const voor = JSON.stringify(ops);
        const s = bouwStand(leeg({ opdrachten: ops }));
        expect([s.kamers.find((k) => k.slug === 'bierkenner')!.agents.find((a) => a.id === 'feitenzoeker')!.kostenCents, s.kelder.mislukt, JSON.stringify(ops)]).toEqual([7, 1, voor]);
    });
    it('losse klussen: per onderwerp telt de nieuwste', () => {
        const los = (id: string, onderwerp: string, status: OpdrachtRij['status'], u: number) => bon(id, 'studio', 'keurmeester', status, u, { keten_id: null, onderwerp });
        expect(geldendeBonnen([los('1', 'A', 'vast', 5), los('2', 'A', 'klaar', 2), los('3', 'B', 'vast', 4)], NU).map((o) => o.id).sort()).toEqual(['2', '3']);
    });
});

describe('3. een oude fout houdt het lampje niet aan', () => {
    const stop = (uren: number) => ({ ketens: [keten('s', { soort: 'drank', status: 'fout', proef: true, created_at: uur(uren) })] });
    it('vandaag wel, na een dag niet meer; hij blijft op het bord en in de zin staan', () => {
        expect(kamer('factuur-prijs', stop(23)).lampje).toBe('vast');
        const k = kamer('factuur-prijs', stop(25));
        expect([k.lampje, k.tel.vast, k.bord[0].status, kamerzin(k)]).toEqual(['vrij', 1, 'vast', 'Rustig · oude fout']);
        const met = kamer('factuur-prijs', { ketens: [...stop(25).ketens, keten('g', { soort: 'drank', status: 'klaar' })] });
        expect([met.lampje, kamerzin(met)]).toEqual(['klaar', 'Rustig · oude fout']);
    });
    it('een storing is nu stuk: het lampje van Onderhoud blijft aan, ook als de laatste ronde lang geleden was', () => {
        const stuk = { bolletjes: [{ taak: 'kantoor-drankketen', kleur: 'rood' as const, reden: '3 of meer geplande runs gemist.', laatsteRun: uur(200) }] };
        expect([kamer('onderhoud', stuk).lampje, kamer('factuur-prijs', stuk).lampje]).toEqual(['vast', 'vrij']);
    });
    it('een oud afgekeurd concept, paspoort of foto houdt het lampje ook niet aan', () => {
        const c = (u: number, opmerkingen: number) => ({ soort: 'kaartje', titel: 'Proefbier', status: 'concept', opmerkingen, created_at: uur(u) });
        expect(kamer('etalage', { concepten: [c(900, 1), c(1, 0)] })).toMatchObject({ lampje: 'klaar', oudeFout: true });
        expect(kamer('etalage', { concepten: [c(2, 1)] }).lampje).toBe('vast');
        expect(kamer('studio', { studioFotos: [{ sleutel: 'x', goed: false, created_at: uur(100) }] })).toMatchObject({ lampje: 'klaar', oudeFout: true });
    });
    it('een factuur die Mathijs zelf invoerde is geen fout meer', () => {
        const kaart = { id: 'f', dossierId: 'd', afzender: 'a@b.test', factuurnummer: 'VF-1', datum: null, totaalCents: null, credit: false, stand: 'niet_gelezen', punten: ['een scan'], leverancier: null, vraag: null, vraagtekst: null, vraagjes: [],
            zelfInvoeren: false, magKlaar: false, nummers: { kvk: null, btw: null, iban: null }, regels: [], sinds: uur(2), telling: null, verschillen: 0 } satisfies Bordkaart;
        expect(kamer('factuur-prijs', { facturen: factuurbord([kaart]) }).lampje).toBe('vast');
        expect(kamer('factuur-prijs', { facturen: factuurbord([{ ...kaart, alIngevoerd: 'i' }]) }).lampje).toBe('klaar');
    });
});
