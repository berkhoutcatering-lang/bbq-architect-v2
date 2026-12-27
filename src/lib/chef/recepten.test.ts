import { describe, expect, it } from 'vitest';
import { volgendeStap } from './dossier';
import { keurRecept, kiloNaarGram, leesReden, maakReceptSql, opschalen, perFase, type ReceptKaart } from './recepten';

// Alle getallen en namen hieronder zijn fictief.
const kaart = (over: Partial<ReceptKaart> = {}): ReceptKaart => ({
    naam: 'Fictief gerecht', belofte: 'Fictief', kanaal: 'winkel', status: 'later', volgorde: 1, basis_gram: 1000, titel: 'Voorstel, nog niet geproefd', notities: ["Let op: fictief 's avonds"],
    verpakking: null, thuis: null, stappen: [{ tekst: 'Fictieve stap' }], bron: 'X01',
    regels: [{ naam: 'Fictief spul', gram: 123.5, fase: 'Basis', functie: null, basis: 'totale_mix', schaalregel: 'lineair', zout_per_100g: null, ontbreekt: null }], ...over,
});

describe('toelichting bij een versie', () => {
    it('leest titel en punten', () => expect(leesReden('Voorstel\nLet op: heet: pas op\nlosse regel')).toEqual({ titel: 'Voorstel', notities: [{ kop: 'Let op', tekst: 'heet: pas op' }, { kop: '', tekst: 'losse regel' }] }));
    it('een gewone reden blijft een titel', () => expect(leesReden('Minder zoet: beter')).toEqual({ titel: 'Minder zoet: beter', notities: [] }));
    it('leeg is leeg', () => expect(leesReden(null)).toEqual({ titel: null, notities: [] }));
});

describe('recept per fase en op een ander gewicht', () => {
    it('houdt de volgorde van het recept', () => expect(perFase([{ fase: 'B', volgorde: 2 }, { fase: 'A', volgorde: 1 }, { fase: 'A', volgorde: 3 }]).map((g) => [g.fase, g.regels.length])).toEqual([['A', 2], ['B', 1]]));
    it('rekent om en geeft gram per kilo', () => expect(opschalen({ gram: 50, schaalregel: 'lineair' }, 1000, 2500)).toEqual({ gram: 125, perKilo: 50, vast: null }));
    it('zonder ander gewicht verandert er niets', () => expect(opschalen({ gram: 50, schaalregel: 'per_bak' }, 1000, null)).toEqual({ gram: 50, perKilo: 50, vast: null }));
    it('per bak rekent de app niet zelf om', () => expect(opschalen({ gram: 50, schaalregel: 'per_bak' }, 1000, 2000)).toEqual({ gram: null, perKilo: 50, vast: 50 }));
    it('per keer blijft gelijk', () => expect(opschalen({ gram: 50, schaalregel: 'per_run' }, 1000, 2000).gram).toBe(50));
    it('onbekend blijft onbekend', () => expect(opschalen({ gram: null, schaalregel: 'lineair' }, 1000, 2000)).toEqual({ gram: null, perKilo: null, vast: null }));
    it.each([['12,5', 12500], ['0', null], ['', null], ['-2', null], ['veel', null], ['5000', null]])('kilo %s', (t, uit) => expect(kiloNaarGram(t)).toBe(uit));
});

describe('kaarten inladen', () => {
    it('een goede kaart heeft geen fouten', () => expect(keurRecept(kaart())).toEqual([]));
    it.each([
        ['geen gewicht en geen reden', { regels: [{ ...kaart().regels[0], gram: null }] }], ['nul gram', { regels: [{ ...kaart().regels[0], gram: 0 }] }], ['geen werkwijze', { stappen: [] }],
        ['houdbaarheid', { notities: ['Let op: fictief houdbaar'] }], ['vrij van', { belofte: 'Vrij van fictief' }], ['regeleinde in een punt', { notities: ['a\nb'] }], ['geen rekenbasis', { basis_gram: 0 }],
    ])('weigert: %s', (_n, over) => expect(keurRecept(kaart(over as Partial<ReceptKaart>)).length).toBeGreaterThan(0));
    it('proef draait terug, echt niet, en aanhalingstekens blijven heel', () => {
        const proef = maakReceptSql([kaart()], 'fictief', false), echt = maakReceptSql([kaart()], 'fictief', true);
        expect(proef).toContain('ROLLBACK;'); expect(proef).not.toContain('COMMIT;'); expect(echt).toContain('COMMIT;');
        expect(proef).toContain("fictief ''s avonds");
    });
    it('legt nooit iets vast en zet nooit een etiket op gelezen', () => expect(maakReceptSql([kaart()], 'fictief', true)).not.toMatch(/vastgelegd|etiket_gelezen/));
});

it('een idee met een uitgeschreven recept vraagt eerst om nalezen', () => {
    const beeld = { product: { id: 'x', naam: 'Fictief', status: 'later' }, versies: [{ status: 'concept' }], runs: [], proeven: [], metingen: [], afwijkingen: [] } as unknown as Parameters<typeof volgendeStap>[0];
    expect(volgendeStap(beeld).titel).toBe('Lees het voorstel na');
    expect(volgendeStap({ ...beeld, product: { ...beeld.product, status: 'actief' } }).titel).toBe('Leg je recept vast');
});
