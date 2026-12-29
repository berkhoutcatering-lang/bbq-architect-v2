import { describe, expect, it } from 'vitest';
import { keur, magOpKassa, magOpSite, watWacht, type Keurinvoer, type Keurproduct } from './keuring';

const kaart = {
    plaats: 'Teststad', land: 'België', brouwerij: 'Een brouwerij in Teststad.', oorsprong: 'Een bier voor de test.', smaak: 'Je ruikt citrus. De smaak is zacht bitter.',
    gebrouwenMet: ['water', 'gerstemout'], ibu: null, palet: { bitter: 3, zoet: 2, moutig: 2, fruitig: 4, zuur: 1, body: 3 },
};
const foto = { basis: '00000000-0000-4000-8000-000000000001/testbier-v1', breedte: 1024, hoogte: 1536, maten: [{ w: 640, h: 960 }], formaten: ['webp'] };
const p = (o: Partial<Keurproduct> = {}): Keurproduct => ({
    id: 'p1', naam: 'Test · IPA', type: 'bier', slug: 'test-ipa', kenmerken: { brouwerij: 'Test', stijl: 'IPA', verpakking: { soort: 'blik', cl: 33 }, proefkaart: kaart },
    alcohol: true, alcohol_pct: 6.2, allergenen: ['gluten (gerst)'], ingredienten: null, lekker_bij: 'pulled pork', foto, btw_pct: 21, statiegeld_cents: 15,
    inkoop_excl_cents: 180, winkelprijs_incl_cents: 375, actief: true, ...o,
});
const inv = (o: Partial<Keurproduct> = {}, rest: Partial<Keurinvoer> = {}): Keurinvoer => {
    const product = p(o);
    return {
        product, anderen: [], markt: [], etiket: { stand: 'goedgekeurd', variant: 'EU', inhoud_cl: 33 },
        artikel: { id: 'a1', slug: 'test-ipa', prijs_cents: product.winkelprijs_incl_cents, btw_pct: product.btw_pct, alcohol: product.alcohol, actief: true, kanalen: ['toonbank'] }, ...rest,
    };
};
const fout = (i: Keurinvoer) => keur(i).filter((c) => !c.goed).map((c) => c.controle);

describe('keuring van een bier', () => {
    it('alles goed: mag op de site', () => {
        expect(fout(inv())).toEqual([]);
        expect(magOpSite(keur(inv()))).toBe(true);
    });
    it('allergenen onbekend: wel op de kassa, niet op de site', () => {
        const c = keur(inv({ allergenen: null }));
        expect(c.filter((x) => !x.goed).map((x) => x.controle)).toEqual(['allergenen']);
        expect([magOpKassa(c), magOpSite(c)]).toEqual([true, false]);
    });
    it('0,5% is alcoholvrij: 9% btw, geen 18+, wel ingrediënten', () => {
        expect(fout(inv({ alcohol_pct: 0.5, alcohol: false, btw_pct: 9, ingredienten: ['water'] }))).toEqual([]);
        expect(fout(inv({ alcohol_pct: 0.5, alcohol: true, btw_pct: 9 }))).toEqual(['leeftijd', 'ingredienten']);
        expect(fout(inv({ alcohol_pct: 0.5, alcohol: false, btw_pct: 21, ingredienten: ['water'] }))).toEqual(['btw']);
    });
    it('0,6% is drank: 21% btw en 18+', () => {
        expect(fout(inv({ alcohol_pct: 0.6, alcohol: false, btw_pct: 9, ingredienten: ['water'] }))).toEqual(['leeftijd', 'btw']);
    });
    it('percentage onbekend houdt de kassa tegen', () => {
        expect(magOpKassa(keur(inv({ alcohol_pct: null })))).toBe(false);
    });
    it('statiegeld onbekend is iets anders dan nul', () => {
        expect(fout(inv({ statiegeld_cents: null }))).toEqual(['statiegeld']);
        expect(fout(inv({ statiegeld_cents: 0 }))).toEqual(['statiegeld']);
        const fles = { brouwerij: 'Test', stijl: 'IPA', verpakking: { soort: 'fles', cl: 33 }, proefkaart: kaart };
        expect(fout(inv({ statiegeld_cents: 0, kenmerken: fles }))).toEqual([]);
        expect(fout(inv({ statiegeld_cents: null, kenmerken: fles }))).toEqual(['statiegeld']);
    });
    it('de kassa rekent iets anders dan bij het product staat', () => {
        const i = inv();
        expect(fout({ ...i, artikel: { ...i.artikel!, prijs_cents: 350 } })).toEqual(['prijs']);
    });
    it('Amerikaanse maat of een foto van het Amerikaanse blik', () => {
        expect(fout(inv({ kenmerken: { brouwerij: 'T', stijl: 'IPA', verpakking: { soort: 'blik', cl: 47.3 }, proefkaart: kaart } }))).toEqual(['verpakking', 'variant']);
        expect(fout(inv({}, { etiket: { stand: 'goedgekeurd', variant: 'US', inhoud_cl: 33 } }))).toEqual(['variant']);
    });
    it('hetzelfde bier staat er twee keer in; een andere variant telt niet als dubbel', () => {
        expect(fout(inv({}, { anderen: [{ id: 'p2', naam: 'Test IPA 33cl', actief: true }] }))).toEqual(['dubbel']);
        expect(fout(inv({}, { anderen: [{ id: 'p2', naam: 'Test West Coast IPA', actief: true }, { id: 'p1', naam: 'Test · IPA', actief: true }] }))).toEqual([]);
    });
    it('onder de inkoop mag niet op de site; ver van de markt is een melding met Mister Hop als leidraad', () => {
        expect(fout(inv({ inkoop_excl_cents: 400 }))).toEqual(['verlies']);
        const c = keur(inv({}, { markt: [{ winkel: 'Mister Hop', prijs_cents: 550 }, { winkel: 'Ander', prijs_cents: 375 }] }));
        expect(c.find((x) => x.controle === 'marktprijs')).toMatchObject({ goed: false, houdt_tegen: 'niets' });
        expect(magOpSite(c)).toBe(true);
    });
    it('verboden woorden en een afgekeurde foto houden de site tegen', () => {
        expect(fout(inv({ lekker_bij: 'lokale kaas' }))).toEqual(['tekst']);
        expect(fout(inv({}, { etiket: { stand: 'concept', variant: 'EU', inhoud_cl: 33 } }))).toEqual(['foto']);
    });
    it('de ochtendlijst krijgt één vraag voor alle bieren samen', () => {
        const mist = keur(inv({ allergenen: null }));
        expect(watWacht([{ naam: 'Goed', controles: keur(inv()) }])).toBeNull();
        expect(watWacht([{ naam: 'A', controles: mist }, { naam: 'B', controles: mist }])!.vraag).toBe('2 bieren staan nog niet op de site. Alleen de foto van de achterkant mist: A, B.');
    });
});
