import { describe, expect, it } from 'vitest';
import { BestelVoorstelSchema, naarInvoer, type ArtikelInfo, type BestelVoorstel } from './bestelling';
import { keuzesVoor, pasKeuzesToe } from './keuzes';

const art = (slug: string, naam: string, centen: number | null, eenheid = 'per stuk', extra: Partial<ArtikelInfo> = {}): ArtikelInfo =>
    ({ slug, naam, actief: true, prijs_cents: centen, verkoop_per: 'stuk', kiloprijs_cents: null, btw_pct: 9, minimum: 1, eenheid, ...extra });
const kg = (slug: string, naam: string, centen: number | null) => art(slug, naam, centen, 'per kg', { verkoop_per: 'kg', kiloprijs_cents: centen });

const LIJST: ArtikelInfo[] = [
    art('charcuterie', 'Charcuterie', 825, 'per persoon', { minimum: 4 }),
    art('charcuterie-de-luxe', 'Charcuterie de luxe', 1250, 'per persoon', { minimum: 4 }),
    art('hapjesplank', 'Hapjesplank', 600, 'per persoon', { minimum: 6 }),
    art('droge-worst', 'Droge worst', 300),
    art('entrecote', 'Entrecote', 575, 'per 100 gram'),
    kg('entrecote-per-kg', 'Entrecote', 5750),
    kg('varkensrollade-per-kg', 'Varkensrollade', 1650),
    art('kerst-box', 'Kerst-Box', 2350, 'per persoon', { minimum: 2 }),
    art('uit', 'Rookworst', 500, 'per stuk', { actief: false }),
    art('geen-prijs', 'Kerstkalkoen', null),
];
const regels = (...r: Record<string, unknown>[]): BestelVoorstel['regels'] => BestelVoorstelSchema.parse({ naam: 'Testman', ophaaldag: '2027-01-02', regels: r }).regels;
const maat = (naam: string, aantal = 8, extra = {}) => ({ soort: 'op-maat', naam, aantal, ...extra });
const slugs = (r: BestelVoorstel['regels']) => keuzesVoor(r, LIJST).map((k) => k.opties.map((o) => o.slug));

describe('keuzesVoor', () => {
    it('"charcutterie 8" (met spelfout) → Charcuterie met de prijs erbij, de luxe als tweede', () => {
        expect(keuzesVoor(regels(maat('charcutterie')), LIJST)).toEqual([{ regel: 0, tekst: 'charcutterie', opties: [
            { slug: 'charcuterie', naam: 'Charcuterie', prijs: '€ 8,25 per persoon', centen: 825, perKg: false, minimum: 4 },
            { slug: 'charcuterie-de-luxe', naam: 'Charcuterie de luxe', prijs: '€ 12,50 per persoon', centen: 1250, perKg: false, minimum: 4 },
        ] }]);
    });
    it('wat de AI noemt staat vooraan, ook als de woorden er niet op lijken; een onbekende slug valt weg', () => {
        expect(slugs(regels(maat('bbq gourmetpakket', 5, { lijktOp: ['bestaat-niet', 'kerst-box'] })))).toEqual([['kerst-box']]);
    });
    it('geen rookworst als gewone worst, geen kalkoen als Kerst-Box, niets dat uit staat of geen prijs heeft', () => {
        expect(slugs(regels(maat('rookworst'), maat('kerstkalkoen'), maat('buffet')))).toEqual([]);
    });
    it('een gewicht zoekt bij de kiloprijzen, een aantal nooit bij "per 100 gram"', () => {
        expect(slugs(regels({ soort: 'gewicht', slug: null, omschrijving: 'rollade', gram: 1500 }))).toEqual([['varkensrollade-per-kg']]);
        expect(slugs(regels({ soort: 'gewicht', slug: null, omschrijving: 'entrecote', gram: 800 }))).toEqual([['entrecote-per-kg']]);
        expect(slugs(regels(maat('entrecote', 2)))).toEqual([]);
    });
    it('een regel met een afgesproken prijs of een gekozen product vraagt niets meer', () => {
        expect(slugs(regels(maat('charcuterie', 8, { stukCenten: 1000 }), { soort: 'stuk', slug: 'charcuterie', omschrijving: 'charcuterie', aantal: 8 }))).toEqual([]);
    });
    it('de plek van de regel klopt, ook als er regels tussen zitten zonder keuze', () => {
        expect(keuzesVoor(regels(maat('buffet'), maat('droge worst', 2)), LIJST).map((k) => k.regel)).toEqual([1]);
    });
});

describe('pasKeuzesToe', () => {
    const r = regels(maat('charcuterie', 8, { toelichting: '2 plankjes' }), maat('buffet', 20));
    const invoer = (x: BestelVoorstel['regels']) => naarInvoer(BestelVoorstelSchema.parse({ naam: 'Testman', ophaaldag: '2027-01-02', regels: x }), LIJST, '00000000-0000-4000-8000-000000000000').invoer.regels;
    it('gekozen: het product, met aantal en toelichting; de prijs komt uit de database', () => {
        expect(invoer(pasKeuzesToe(r, { 0: 'charcuterie' }))).toEqual([
            { soort: 'artikel', slug: 'charcuterie', aantal: 8, stukCenten: null, toelichting: '2 plankjes' },
            { soort: 'op-maat', naam: 'buffet', aantal: 20, toelichting: '', stukCenten: null, btwPct: 9 },
        ]);
    });
    it('"Nee, op maat" laat de regel zoals hij was', () => {
        expect(pasKeuzesToe(r, { 0: null })).toEqual(r);
    });
    it('een gewicht houdt zijn gram en krijgt de kiloprijs in de toelichting', () => {
        const g = regels({ soort: 'gewicht', slug: null, omschrijving: 'rollade', gram: 1500, toelichting: 'niet te dik' });
        expect(invoer(pasKeuzesToe(g, { 0: 'varkensrollade-per-kg' }))[0]).toMatchObject({ soort: 'op-maat', naam: 'Varkensrollade, ± 1,5 kg', stukCenten: null, toelichting: 'niet te dik. Kiloprijs € 16,50. Ongeveer € 24,75 voor 1,5 kg; afrekenen na wegen.' });
    });
});
