import { describe, expect, it } from 'vitest';
import { isArtikelnummer, kortEtiketnaam, zonderDubbele } from './inkoop';

describe('kortEtiketnaam', () => {
    it.each([
        ['Honing-mosterdsaus, emmer 2,7 ltr', 'honing-mosterdsaus'],
        ['Kipdij reepjes piri piri,bak 1 kg', 'kipdij reepjes piri piri'],
        ['Runderlap, portie circa 80 gr', 'runderlap'],
        ['Honing mosterd dressing 35 ml per zakje, doos 54 zakjes', 'honing mosterd dressing'],
        ['Ketjapsaus emmer 2,7 ltr', 'ketjapsaus'],
        ['Dryrub mix kip (1 kg)', 'dryrub mix kip'],
        ['Tarwebloem T45 1kg', 'tarwebloem t45'],
        ['Bloem tipo 00 5kg', 'bloem tipo 00'],
        ['Rookvlees, 100 gram', 'rookvlees'],
        ['Augurken 70-80 stuks, blik 10 ltr', 'augurken'],
        ['Kipdij burger 110/150 gr per stuk, doos 5 kg', 'kipdij burger'],
        ['Worstenbroodjes 30 stuks à 30 gr per zak, doos 4 zakken', 'worstenbroodjes'],
        ['Paksoi +/-300 gr per stuk, kist 10 stuks', 'paksoi'],
        ['Paprika geel verpakt 9 x 3 stuks per kist', 'paprika geel verpakt'],
    ])('haalt de inhoud eraf: %s', (vol, kort) => expect(kortEtiketnaam(vol)).toBe(kort));

    it.each([
        ['Nagelhout, gesneden'], ['Brie 60%'], ['Schnitzel, gepaneerd'], ['Witte uienblokjes 20 mm'], ['Skuumkoppe 6%'], ['Ossenhaas 4/5 premium heel'], ['1-2-3 bouillon'], ['Saus met ui, tomaat en paprika'],
        ['Kaas, stukjes'], ['Chips, bakbanaan'],
    ])('laat staan wat bij de naam hoort: %s', (naam) => expect(kortEtiketnaam(naam)).toBe(naam.toLowerCase()));

    it('wordt nooit leeg', () => {
        expect(kortEtiketnaam('500 gr')).toBe('500 gr');
        expect(kortEtiketnaam('')).toBe('');
    });
});

it('zonderDubbele: zelfde leverancier en nummer één keer, zonder nummer blijft alles staan', () => {
    const a = (id: number, leverancier: string | null, artikelnummer: string | null) => ({ id, leverancier, artikelnummer });
    expect(zonderDubbele([a(1, 'X', '12'), a(2, 'x', '12'), a(3, 'Y', '12'), a(4, 'X', null), a(5, 'X', null)]).map((r) => r.id)).toEqual([1, 3, 4, 5]);
});

it('isArtikelnummer: alleen nummers, nooit tekens die de zoekvraag veranderen', () => {
    expect(['286900', '157389FL'].map(isArtikelnummer)).toEqual([true, true]);
    expect(['mosterd', '2%', '12', '1234,name', '1234)', '123%'].map(isArtikelnummer)).toEqual([false, false, false, false, false, false]);
});
