import { describe, expect, it } from 'vitest';
import { beoordeel, type TeBeoordelen } from './voorstel';
import type { Verkoop } from './verkoop';

const NU = new Date('2027-02-15T10:00:00Z');
const p = (over: Partial<TeBeoordelen> = {}): TeBeoordelen => ({
    id: 'a', naam: 'Blond', eenheid: 'stuk', voorraad: 4, voorraad_bezet: 0, minimum: null, par_niveau: null,
    bestel_hoeveelheid: 12, bestel_eenheid_naam: 'doos', bestel_prijs_cents: 1800, bestel_handmatig: null, leverancier_id: 1, ...over,
});
const v = (n: number, over: Partial<Verkoop> = {}): Verkoop => ({ afboekingen: n ? [{ winkel_product_id: 'a', hoeveelheid: -n }] : [], sinds: '2027-01-01', begonnen: new Map(), ...over });

describe('mag er een aantal staan', () => {
    it('een minimum gaat voor op de verkoop, en de verkoop staat er wel bij', () => {
        const o = beoordeel(p({ minimum: 6, par_niveau: 20 }), 0, v(40), NU);
        expect(o).toMatchObject({ herkomst: 'minimum', perWeek: 10, mist: [], regel: { nodig: 16, besteld: 24 } });
    });
    it('zonder minimum komt het aantal uit de verkoop', () => {
        expect(beoordeel(p(), 0, v(40), NU)).toMatchObject({ herkomst: 'verkoop', perWeek: 10, regel: { nodig: 16, besteld: 24, eenheid_label: '2 dozen (12)' } });
    });
    it('meer gereserveerd dan er ligt: het tekort komt erbij', () => {
        expect(beoordeel(p({ voorraad: 4, voorraad_bezet: 10 }), 0, v(40), NU).regel).toMatchObject({ beschikbaar: -6, nodig: 26 });
    });
    it('ligt er nog voor langer dan een week, dan niets, en er mist niets', () => {
        expect(beoordeel(p({ voorraad: 30 }), 0, v(40), NU)).toMatchObject({ regel: null, mist: [] });
    });
    it('te kort bijgehouden: geen aantal', () => {
        expect(beoordeel(p(), 0, v(6, { sinds: '2027-02-10' }), NU)).toMatchObject({ regel: null, perWeek: null, mist: ['minimum', 'verkoop'], uitleg: 'Geen minimum, en de verkoop is pas 5 dagen bijgehouden. Na 7 dagen kan het kantoor rekenen.' });
    });
    it('vandaag begonnen: geen aantal, hoe hard het ook gaat', () => {
        expect(beoordeel(p({ voorraad: 2 }), 0, v(22, { begonnen: new Map([['a', '2027-02-15']]) }), NU)).toMatchObject({ regel: null, perWeek: null, mist: ['minimum', 'verkoop'], uitleg: expect.stringContaining('pas sinds vandaag bijgehouden') });
        expect(beoordeel(p(), 0, null, NU).uitleg).toContain('is nog niet bijgehouden');
    });
    it('een nieuw product telt vanaf zijn eigen eerste dag, niet vanaf het begin van het logboek', () => {
        expect(beoordeel(p(), 0, v(6, { begonnen: new Map([['a', '2027-02-12']]) }), NU)).toMatchObject({ regel: null, perWeek: null });
        expect(beoordeel(p(), 0, v(20, { begonnen: new Map([['a', '2027-02-01']]) }), NU)).toMatchObject({ herkomst: 'verkoop', perWeek: 10 });
    });
    it('niets verkocht is iets anders dan niet bijgehouden', () => {
        expect(beoordeel(p(), 0, v(0), NU)).toMatchObject({ regel: null, perWeek: 0, mist: ['minimum'] });
        expect(beoordeel(p(), 0, null, NU)).toMatchObject({ regel: null, perWeek: null, mist: ['minimum', 'verkoop'] });
    });
    it('zonder besteleenheid geen hele dozen en geen prijs per stuk', () => {
        const o = beoordeel(p({ bestel_hoeveelheid: null }), 0, v(40), NU);
        expect(o).toMatchObject({ mist: ['besteleenheid'], regel: { besteld: 16, eenheid_label: null, prijs_per_eenheid_eur: null } });
    });
    it('de prijs van een gram is een deel van een cent en blijft dat', () => {
        const o = beoordeel(p({ eenheid: 'gram', minimum: 500, par_niveau: 4000, voorraad: 0, bestel_hoeveelheid: 4000, bestel_prijs_cents: 5000 }), 0, null, NU);
        expect(o.regel!.prijs_per_eenheid_eur! * o.regel!.besteld).toBeCloseTo(50, 6);
    });
});
