import { describe, expect, it } from 'vitest';
import { allergenenInTekst, allergenenTekst, herkendeWoorden, leesLeverancierstekst, markeer, nietAangevinkt, nietInTekst, sporenTekst, voorgesteld, zonderOpmaak } from './allergenen';

describe('allergenenTekst', () => {
    it('zet de graansoort achter gluten', () => {
        expect(allergenenTekst(['soja', 'tarwe', 'gerst', 'gluten'])).toEqual(['gluten (tarwe, gerst)', 'soja']);
        expect(allergenenTekst(['gluten'])).toEqual(['gluten']);
    });
    it('sporen in één zin', () => {
        expect(sporenTekst(['melk'])).toBe('kan sporen van melk bevatten');
        expect(sporenTekst(['selderij', 'melk', 'mosterd'])).toBe('kan sporen van melk, selderij en mosterd bevatten');
        expect(sporenTekst([])).toBeNull();
    });
});

describe('woorden herkennen', () => {
    it('vindt samengestelde woorden', () => {
        expect(allergenenInTekst('water, mosterdzaad, melkeiwit, tarwebloem, knolselderij')).toEqual(['tarwe', 'melk', 'selderij', 'mosterd']);
    });
    it('trapt niet in woorden die erop lijken', () => {
        expect(allergenenInTekst('kokosmelk, cacaoboter, nootmuskaat, boekweit, melkzuur, eikenhout, prei, rijstebloem, zonnebloemolie, bloemkool, kokosnoot')).toEqual([]);
    });
    it('plantaardige melk is de plant, niet melk', () => {
        expect(allergenenInTekst('sojamelk, pindakaas, amandelmelk')).toEqual(['pinda', 'soja', 'amandel']);
    });
    it('los "eiwit" zegt niets over ei', () => {
        expect(allergenenInTekst('gehydrolyseerd eiwit')).toEqual([]);
    });
});

describe('zelf voorstellen', () => {
    const SALADE = 'gekookte aardappelen, 20% SCHARRELEIEREN, olie (raap), voedingszuur (melkzuur), scharreleigeel, tarwezetmeel, zout, mosterdzaad, aroma (soja), emulgator (E450)';
    it('haalt de allergenen uit een lijst zonder regel "Bevat:", met de reden erbij', () => {
        expect(voorgesteld(SALADE, [], [])).toEqual(['tarwe', 'ei', 'soja', 'mosterd']);
        expect(herkendeWoorden(SALADE)).toEqual([
            { allergeen: 'tarwe', woorden: ['tarwezetmeel'] }, { allergeen: 'ei', woorden: ['scharreleieren', 'scharreleigeel'] },
            { allergeen: 'soja', woorden: ['soja'] }, { allergeen: 'mosterd', woorden: ['mosterdzaad'] },
        ]);
    });
    it('wat je uitzet blijft uit, en dan waarschuwt de controle', () => {
        const v = voorgesteld(SALADE, [], ['soja']);
        expect(v).toEqual(['tarwe', 'ei', 'mosterd']);
        expect(nietAangevinkt(SALADE, v)).toEqual(['soja']);
    });
    it('de regel "Bevat:" blijft staan en krijgt de graansoort erbij', () => {
        expect(voorgesteld('tarwebloem, gluten', ['gluten', 'melk'], [])).toEqual(['gluten', 'tarwe', 'melk']);
        expect(voorgesteld('gluten', ['tarwe'], [])).toEqual(['tarwe']);
    });
    it.each([
        ['scharreleieren', 'ei'], ['boereneieren', 'ei'], ['eidooier', 'ei'], ['eiersalade', 'ei'], ['kippeneiwit', 'ei'], ['kruidenboter', 'melk'], ['mozzarella', 'melk'],
        ['panko', 'gluten'], ['moutextract', 'gluten'], ['ketjap', 'soja'], ['arachideolie', 'pinda'], ['trassi', 'schaaldieren'], ['selder', 'selderij'], ['surimi', 'vis'],
    ])('kent %s', (woord, a) => expect(allergenenInTekst(woord)).toEqual([a]));
    it.each(['oesterzwammen', 'melkvrij', 'tarwevrije', 'eikenhout', 'eigen', 'boterhamworst', 'bloemkool', 'vleeskaas', 'zonnebloemolie', 'eiwit'])('trapt niet in %s', (w) => expect(allergenenInTekst(w)).toEqual([]));
});

describe('markeer', () => {
    it('zet alleen de aangevinkte allergenen tussen sterretjes', () => {
        expect(markeer('water, mosterdzaad, melkeiwit', ['mosterd'])).toBe('water, *mosterdzaad*, melkeiwit');
        expect(markeer('tarwebloem, zout', ['gluten'])).toBe('*tarwebloem*, zout');
    });
    it('haalt de opmaak van de leverancier weg', () => {
        expect(zonderOpmaak('MOSTERDzaad, {tarwe}bloem, *melk*, E412, MSG')).toBe('mosterdzaad, tarwebloem, melk, E412, MSG');
    });
    it('is twee keer draaien gelijk aan één keer', () => {
        const een = markeer('MELK, zout', ['melk']);
        expect(markeer(een, ['melk'])).toBe(een);
    });
});

describe('controle tekst tegen vinkjes', () => {
    it('meldt melk in een mosterdsaus waar alleen mosterd is aangevinkt', () => {
        expect(nietAangevinkt('water, mosterdzaad, melkeiwit', ['mosterd'])).toEqual(['melk']);
    });
    it('gluten aangevinkt dekt tarwe', () => {
        expect(nietAangevinkt('tarwebloem', ['gluten'])).toEqual([]);
        expect(nietInTekst('tarwebloem', ['gluten'])).toEqual([]);
    });
    it('meldt een vinkje dat niet in de tekst staat', () => {
        expect(nietInTekst('water, zout', ['soja'])).toEqual(['soja']);
    });
});

describe('leesLeverancierstekst', () => {
    it('leest een productpagina met beide kopjes', () => {
        const g = leesLeverancierstekst(`Ingrediënten Ingrediënten: water, suiker, 6% mosterd (water, MOSTERDzaad, zout), MELKeiwit, specerijen (bevat MOSTERD), zout.
Allergie informatie Bevat: Melk, mosterd.
Aanvullende vermeldingen Gegarandeerde minimale houdbaarheid: 14 dagen`);
        expect(g.ingredienten).toBe('water, suiker, 6% mosterd (water, MOSTERDzaad, zout), MELKeiwit, specerijen (bevat MOSTERD), zout');
        expect(g).toMatchObject({ bevat: ['melk', 'mosterd'], kanBevatten: [], allergenenGevonden: true, onbekend: [] });
    });
    it('leest bevat en kan bevatten apart', () => {
        const g = leesLeverancierstekst('Ingrediënten 55% varkensvlees, {tarwe}bloem Allergie informatie Bevat: Gerst, gluten, soja, tarwe. Kan bevatten: Melk, mosterd, selderij. Aanvullende vermeldingen x');
        expect(g.bevat).toEqual(['gluten', 'tarwe', 'gerst', 'soja']);
        expect(g.kanBevatten).toEqual(['melk', 'selderij', 'mosterd']);
        expect(g.ingredienten).toBe('55% varkensvlees, {tarwe}bloem');
    });
    it('geen allergieblok is onbekend, niet geen', () => {
        const g = leesLeverancierstekst('Ingrediënten: kokosnootextract, water');
        expect(g).toMatchObject({ ingredienten: 'kokosnootextract, water', bevat: [], allergenenGevonden: false });
    });
    it('"specerijen (bevat mosterd)" in de ingrediënten telt niet als allergieregel', () => {
        expect(leesLeverancierstekst('Ingrediënten: water, specerijen (bevat mosterd)').allergenenGevonden).toBe(false);
    });
    it('een onbekend woord achter Bevat wordt gemeld', () => {
        expect(leesLeverancierstekst('Allergie informatie Bevat: melk, raapzaad.')).toMatchObject({ bevat: ['melk'], onbekend: ['raapzaad'] });
    });
    it('alleen een lijst plakken mag ook', () => {
        expect(leesLeverancierstekst('varkensvlees, zout').ingredienten).toBe('varkensvlees, zout');
    });
    it('alleen kan bevatten', () => {
        expect(leesLeverancierstekst('Ingrediënten: zout, peper. Allergie informatie Kan bevatten: noten, gluten.')).toMatchObject({ bevat: [], kanBevatten: ['gluten', 'noten'], allergenenGevonden: true });
    });
});
