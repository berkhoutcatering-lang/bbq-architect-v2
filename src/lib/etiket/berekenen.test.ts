import { describe, expect, it } from 'vitest';
import { berekenEtiket, etiketStand, maaktKring, type Bronnen, type Onderdeel, type Productkaart } from './berekenen';
import { controleerEtiket } from '@/lib/winkel/opGewicht';

const kaart = (id: string, over: Partial<Productkaart> = {}): Productkaart => ({ id, naam: id, etiketnaam: id, ingredienten: null, bevat: [], kan_bevatten: [], bevestigd: true, ...over });
const regel = (over: Partial<Onderdeel>): Onderdeel => ({ naam: 'regel', gram: null, kaart_id: null, component_id: null, ...over });
const bronnen = (kaarten: Productkaart[], recepturen: [number, string, Onderdeel[]][] = []): Bronnen => ({
    kaarten: new Map(kaarten.map((k) => [k.id, k])),
    recepturen: new Map(recepturen.map(([id, naam, onderdelen]) => [id, { naam, onderdelen }])),
});

const vlees = kaart('varkensprocureur');
const saus = kaart('saus', { naam: 'Voorbeeldsaus, emmer 2 ltr', etiketnaam: 'honing-mosterdsaus', ingredienten: 'water, MOSTERDzaad, MELKeiwit', bevat: ['melk', 'mosterd'] });

describe('berekenEtiket', () => {
    it('telt producten op en zegt waar elk allergeen vandaan komt', () => {
        const u = berekenEtiket([regel({ kaart_id: 'varkensprocureur' }), regel({ kaart_id: 'saus' })], bronnen([vlees, saus]));
        expect(u.compleet).toBe(true);
        expect(u.etiket.ingredienten).toEqual(['varkensprocureur', '*honing-mosterdsaus* (water, *mosterdzaad*, *melkeiwit*)']);
        expect(u.etiket.allergenen).toEqual(['melk', 'mosterd']);
        expect(u.herkomst).toEqual([{ allergeen: 'melk', uit: ['honing-mosterdsaus'] }, { allergeen: 'mosterd', uit: ['honing-mosterdsaus'] }]);
        expect(controleerEtiket(u.etiket)).toBeNull();
    });
    it('zet het zwaarste vooraan, maar alleen als elk gewicht bekend is', () => {
        const b = bronnen([vlees, saus]);
        expect(berekenEtiket([regel({ kaart_id: 'saus', gram: 100 }), regel({ kaart_id: 'varkensprocureur', gram: 900 })], b).ingredienten[0]).toBe('varkensprocureur');
        expect(berekenEtiket([regel({ kaart_id: 'saus', gram: 100 }), regel({ kaart_id: 'varkensprocureur' })], b).ingredienten[0]).toContain('saus');
    });
    it('rekent door een eigen receptuur heen', () => {
        const u = berekenEtiket([regel({ kaart_id: 'varkensprocureur' }), regel({ component_id: 7 })], bronnen(
            [vlees, kaart('zout'), kaart('mosterdpoeder', { bevat: ['mosterd'] })],
            [[7, 'Dry rub', [regel({ kaart_id: 'zout' }), regel({ kaart_id: 'mosterdpoeder' })]]],
        ));
        expect(u.etiket.ingredienten[1]).toBe('dry rub (zout, *mosterdpoeder*)');
        expect(u.bevat).toEqual(['mosterd']);
    });
    it('een onbekend of onbevestigd product houdt het etiket tegen, met naam', () => {
        const u = berekenEtiket([regel({ naam: 'marinade' }), regel({ kaart_id: 'saus' })], bronnen([{ ...saus, bevestigd: false }]));
        expect(u.compleet).toBe(false);
        expect(u.mist.map((m) => [m.naam, m.waarom])).toEqual([['marinade', 'geen_product'], ['Voorbeeldsaus, emmer 2 ltr', 'niet_bevestigd']]);
        expect(u.bevat).toEqual(['melk', 'mosterd']);
    });
    it('mist iets in een eigen receptuur, dan staat erbij in welke', () => {
        const u = berekenEtiket([regel({ component_id: 7 })], bronnen([], [[7, 'Dry rub', [regel({ naam: 'msg' })]]]));
        expect(u.mist).toEqual([{ naam: 'msg', waarom: 'geen_product', via: 'Dry rub', kaart_id: null, component_id: null }]);
    });
    it('zegt alleen "geen" als alles is nagekeken', () => {
        expect(berekenEtiket([regel({ kaart_id: 'varkensprocureur' })], bronnen([vlees])).etiket.allergenen).toEqual(['geen']);
        expect(berekenEtiket([regel({ naam: 'iets' })], bronnen([])).etiket.allergenen).toEqual([]);
        expect(berekenEtiket([], bronnen([])).compleet).toBe(false);
    });
    it('sporen staan in de lijst en vervallen als het er zeker in zit', () => {
        const b = bronnen([kaart('rub', { kan_bevatten: ['noten', 'melk'] }), saus]);
        expect(berekenEtiket([regel({ kaart_id: 'rub' })], b).etiket).toEqual({ ingredienten: ['rub', 'kan sporen van melk en noten bevatten'], allergenen: ['kan sporen van melk en noten bevatten'] });
        expect(berekenEtiket([regel({ kaart_id: 'rub' }), regel({ kaart_id: 'saus' })], b).kanBevatten).toEqual(['noten']);
    });
    it('past de lijst niet op de sticker, dan alleen de allergenen', () => {
        const u = berekenEtiket([regel({ kaart_id: 'lang' })], bronnen([kaart('lang', { ingredienten: `MELK, ${'water, '.repeat(60)}zout`, bevat: ['melk'] })]));
        expect(u.teLang).toBe(true);
        expect(u.etiket).toEqual({ ingredienten: [], allergenen: ['melk'] });
    });
    it('een allergeen dat de tekst niet noemt komt erachter te staan', () => {
        const u = berekenEtiket([regel({ kaart_id: 'varkensprocureur' }), regel({ kaart_id: 'w' })], bronnen([vlees, kaart('w', { etiketnaam: 'worcestersaus', ingredienten: 'azijn, suiker', bevat: ['gluten', 'gerst', 'vis'] })]));
        expect(u.etiket.ingredienten).toEqual(['varkensprocureur', 'worcestersaus (azijn, suiker; bevat: *gluten* (*gerst*), *vis*)']);
        expect(controleerEtiket(u.etiket)).toBeNull();
        expect(berekenEtiket([regel({ kaart_id: 'varkensprocureur' }), regel({ kaart_id: 'u' })], bronnen([vlees, kaart('u', { etiketnaam: 'gebakken uien', bevat: ['gluten'] })])).etiket.ingredienten).toEqual(['varkensprocureur', 'gebakken uien (bevat: *gluten*)']);
    });
    it('kant-en-klaar ingekocht: de lijst van de leverancier, zonder de naam er nog eens omheen', () => {
        const een = (over: Partial<Productkaart>) => berekenEtiket([regel({ kaart_id: 'k' })], bronnen([kaart('k', over)])).etiket;
        const salade = een({ etiketnaam: 'boerensalade', ingredienten: 'ei 40%, mayonaise (raapolie, EIgeel, MOSTERD), zout', bevat: ['ei', 'mosterd'] });
        expect(salade).toEqual({ ingredienten: ['*ei* 40%', '*mayonaise* (raapolie, *eigeel*, *mosterd*)', 'zout'], allergenen: ['ei', 'mosterd'] });
        expect(controleerEtiket(salade)).toBeNull();
        /* De naam noemt mosterd, de lijst niet: dan moet het er alsnog bij. */
        const dressing = een({ etiketnaam: 'mosterddressing', ingredienten: 'water, olie', bevat: ['mosterd'] });
        expect(dressing.ingredienten).toEqual(['water', 'olie', 'bevat: *mosterd*']);
        expect(controleerEtiket(dressing)).toBeNull();
        expect(een({ etiketnaam: 'bavette' })).toEqual({ ingredienten: ['bavette'], allergenen: ['geen'] });
    });
    it('je eigen saus in een potje: wat erin zit, en een tweede product zet de namen terug', () => {
        const b = bronnen([vlees, kaart('zout'), saus], [[7, 'Huissaus', [regel({ kaart_id: 'saus' }), regel({ kaart_id: 'zout' })]]]);
        expect(berekenEtiket([regel({ component_id: 7 })], b).ingredienten).toEqual(['*honing-mosterdsaus* (water, *mosterdzaad*, *melkeiwit*)', 'zout']);
        expect(berekenEtiket([regel({ kaart_id: 'varkensprocureur' }), regel({ component_id: 7 })], b).ingredienten[1]).toMatch(/^huissaus \(/);
    });
    it('niet bevestigd blijft tegenhouden, ook bij één product', () => {
        const u = berekenEtiket([regel({ kaart_id: 'saus' })], bronnen([{ ...saus, bevestigd: false }]));
        expect([u.compleet, u.mist[0]?.waarom, u.bevat]).toEqual([false, 'niet_bevestigd', ['melk', 'mosterd']]);
    });
    it('een receptuur in zichzelf loopt niet vast', () => {
        const rec: [number, string, Onderdeel[]][] = [[1, 'A', [regel({ component_id: 2 })]], [2, 'B', [regel({ component_id: 1 })]]];
        expect(berekenEtiket([regel({ component_id: 1 })], bronnen([], rec)).mist[0]?.waarom).toBe('kring');
        expect(maaktKring(1, rec[0]![2], bronnen([], rec).recepturen)).toBe(true);
        expect(maaktKring(3, rec[0]![2], bronnen([], rec).recepturen)).toBe(false);
    });
});

describe('etiketStand', () => {
    const o = [regel({ kaart_id: 'varkensprocureur' }), regel({ kaart_id: 'saus' })];
    const u = berekenEtiket(o, bronnen([vlees, saus]));
    it('etiket met alleen mosterd mist melk', () => {
        expect(etiketStand(o, u, { ingredienten: [], allergenen: ['mosterd'] })).toEqual({ stand: 'fout', ontbreekt: ['melk'] });
    });
    it('"kan sporen van melk" is niet genoeg', () => {
        expect(etiketStand(o, u, { ingredienten: [], allergenen: ['mosterd', 'kan sporen van melk bevatten'] }).stand).toBe('fout');
    });
    it('staat de lijst erop, dan telt alleen wat daarin vet is', () => {
        expect(etiketStand(o, u, { ingredienten: ['vlees', '*mosterd*'], allergenen: ['mosterd', 'melk'] }).ontbreekt).toEqual(['melk']);
    });
    it('leeg, gelijk, anders en nog niet compleet', () => {
        expect(etiketStand(o, u, { ingredienten: [], allergenen: [] }).stand).toBe('klaar');
        expect(etiketStand(o, u, u.etiket).stand).toBe('klopt');
        expect(etiketStand(o, u, { ingredienten: [], allergenen: ['melk', 'mosterd'] }).stand).toBe('anders');
        expect(etiketStand([], berekenEtiket([], bronnen([])), { ingredienten: [], allergenen: ['mosterd'] }).stand).toBe('hand');
        expect(etiketStand([], berekenEtiket([], bronnen([])), { ingredienten: [], allergenen: [] }).stand).toBe('geen_receptuur');
        const half = [regel({ naam: 'x' })];
        expect(etiketStand(half, berekenEtiket(half, bronnen([])), { ingredienten: [], allergenen: [] }).stand).toBe('mist');
    });
    it('een gemist allergeen wint van "nog niet compleet"', () => {
        const half = [...o, regel({ naam: 'x' })];
        expect(etiketStand(half, berekenEtiket(half, bronnen([vlees, saus])), { ingredienten: [], allergenen: ['mosterd'] }).stand).toBe('fout');
    });
    it('gluten op het etiket dekt tarwe', () => {
        const t = [regel({ kaart_id: 'brood' })];
        const ut = berekenEtiket(t, bronnen([kaart('brood', { ingredienten: 'tarwebloem, zout', bevat: ['gluten', 'tarwe'] })]));
        expect(ut.etiket.allergenen).toEqual(['gluten (tarwe)']);
        expect(controleerEtiket(ut.etiket)).toBeNull();
        expect(etiketStand(t, ut, { ingredienten: [], allergenen: ['gluten'] }).stand).toBe('anders');
    });
});
