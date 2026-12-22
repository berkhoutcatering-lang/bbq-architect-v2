/**
 * De vier kaarten die nog geen eigen testpaar hadden: POST-01, LEES-03, LEES-04, BON-01.
 * Tests uit het takenhandboek v1.3, met het taak-ID in de naam.
 */
import { describe, expect, it } from 'vitest';
import { Postkamer } from './post';
import { keurLezing, zoekLeverancier, type RuweLezing } from './lees';
import { Bonnenkistje } from './bon';

const mail = () => ({
    berichtId: 'msg-1', kanaal: 'mail' as const, afzender: 'factuur@brouwerij-test.nl', onderwerp: 'Factuur F-TEST-001',
    aankomst: '2026-12-21T08:12:00Z',
    bijlagen: [
        { naam: 'F-TEST-001.pdf', mime: 'application/pdf', grootte: 80_000, hash: 'pdf1' },
        { naam: 'F-TEST-001.xml', mime: 'application/xml', grootte: 9_000, hash: 'xml1' },
    ],
});

describe('POST-01 Postontvanger', () => {
    it('POST-01 slaagt: een mail met 2 bijlagen = 2 bronnen met hetzelfde bericht-ID en dezelfde aankomsttijd', () => {
        const pk = new Postkamer('org');
        const b = pk.ontvang(mail());
        expect(b).toHaveLength(2);
        expect(new Set(b.map((x) => x.berichtId))).toEqual(new Set(['msg-1']));
        expect(new Set(b.map((x) => x.aankomst))).toEqual(new Set(['2026-12-21T08:12:00Z']));
    });
    it('POST-01 faalt: dezelfde mail opnieuw opgehaald = geen nieuwe bron', () => {
        const pk = new Postkamer('org');
        pk.ontvang(mail());
        pk.ontvang(mail());
        expect(pk.bronnen).toHaveLength(2);
    });
});

/* De scan zelf leest AI (niet getest hier). Wat wél getest wordt: de keuring erna, die bepaalt wat blijft staan. */
const SCAN = 'Brouwerij Test\nFactuur F-TEST-001\nSchoonoorder Blond 2 doos 24 x 33cl 62,40 124,80\nTotaal excl. btw 12';
const scanLezing = (totaalBron: string): RuweLezing => ({
    kop: {
        factuurnummer: { waarde: 'F-TEST-001', bron: 'Factuur F-TEST-001' },
        totaalExclCents: { waarde: 12480, bron: totaalBron },
    },
    regels: [{ velden: { omschrijving: { waarde: 'Schoonoorder Blond', bron: 'Schoonoorder Blond' }, aantal: { waarde: 2, bron: 'Schoonoorder Blond 2 doos' } }, vindplaats: { pagina: 1, regel: 3 }, regeltekst: 'Schoonoorder Blond 2 doos 24 x 33cl 62,40 124,80' }],
});

describe('LEES-03 Scanlezer (keuring van de scan)', () => {
    it('LEES-03 slaagt: een scherpe scan = tekst met vindplaats per regel', () => {
        const l = keurLezing(scanLezing('Schoonoorder Blond 2 doos 24 x 33cl 62,40 124,80'), SCAN + '4,80');
        expect(l.regels[0].omschrijving).toBe('Schoonoorder Blond');
        expect(l.regels[0].aantal).toBe(2);
        expect(l.regels[0].vindplaats).toEqual({ pagina: 1, regel: 3 });
    });
    it('LEES-03 faalt: het totaal is half afgesneden = totaal leeg en bij niet gevonden', () => {
        const l = keurLezing(scanLezing('Totaal excl. btw 124,80'), SCAN);
        expect(l.kop.totaalExclCents).toBeNull();
        expect(l.nietGevonden).toContain('kop.totaalExclCents');
    });
});

describe('LEES-04 Leverancierszoeker', () => {
    const lijst = [
        { id: 'L1', naam: 'Brouwerij Test B.V.', btwNummer: 'NL001234567B01' },
        { id: 'L2', naam: 'Test Bierhandel', btwNummer: 'NL009999999B01' },
        { id: 'L3', naam: 'De Meteoor' },
    ];
    it('LEES-04 slaagt: een btw-nummer dat bij één leverancier hoort = die leverancier gekoppeld', () => {
        expect(zoekLeverancier({ btwNummer: 'NL 0012.34567 B01', kvk: null, iban: null, leverancierNaam: 'iets anders' }, lijst))
            .toEqual({ soort: 'gekoppeld', id: 'L1', via: 'btw' });
    });
    it('LEES-04: een naam alleen koppelt nooit, ook niet als er maar één op lijkt (regel Mathijs 21-12)', () => {
        expect(zoekLeverancier({ btwNummer: null, kvk: null, iban: null, leverancierNaam: 'De Meteoor' }, lijst)).toEqual({ soort: 'kies', kandidaten: ['L3'] });
    });
    it('LEES-04: btw-nummer met en zonder NL is hetzelfde', () => {
        expect(zoekLeverancier({ btwNummer: '001234567B01', kvk: null, iban: null, leverancierNaam: null }, lijst)).toEqual({ soort: 'gekoppeld', id: 'L1', via: 'btw' });
    });
    it('LEES-04: KvK van de één en btw-nummer van de ander is een vraag, geen koppeling', () => {
        const u = zoekLeverancier({ btwNummer: 'NL001234567B01', kvk: '12345678', iban: null, leverancierNaam: null }, [...lijst, { id: 'L4', naam: 'Ander', kvk: '12345678' }]);
        expect(u).toEqual({ soort: 'kies', kandidaten: ['L1', 'L4'] });
    });
    it('LEES-04 faalt: een naam die op twee leveranciers lijkt = geen koppeling, wel een keuzelijst', () => {
        const u = zoekLeverancier({ btwNummer: null, kvk: null, iban: null, leverancierNaam: 'Test' }, lijst);
        expect(u.soort).toBe('kies');
        if (u.soort === 'kies') expect(u.kandidaten.sort()).toEqual(['L1', 'L2']);
    });
});

describe('BON-01 Dossierbeheerder', () => {
    const bron = { dossierId: 'D-0001', bronId: 'B-0001', hash: 'h1', leverancierId: null, datum: null };
    it('BON-01 slaagt: een nieuw brondocument staat in de inbox met een bon-ID', () => {
        const k = new Bonnenkistje();
        const b = k.leg(bron);
        expect(b.plek).toBe('inbox');
        expect(b.id).toMatch(/^BON-\d{4}$/);
    });
    it('BON-01 faalt: dezelfde bron opnieuw = geen tweede bon', () => {
        const k = new Bonnenkistje();
        k.leg(bron);
        k.leg(bron);
        expect(k.bonnen).toHaveLength(1);
    });
});
