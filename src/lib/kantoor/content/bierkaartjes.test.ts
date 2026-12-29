/** Het printvel voor alle bieren. Alle gegevens verzonnen. */
import { describe, expect, it } from 'vitest';
import { bierkaartje, verhaalVoorKaartje, type BierRij } from './bierkaartjes';
import { kaartjePng } from './kaartje';

const palet = { bitter: 3, zoet: 2, moutig: 2, fruitig: 4, zuur: 1, body: 3 };
const kaart = { plaats: 'Assen', land: 'Nederland', brouwerij: 'Een kleine brouwerij aan het water.', oorsprong: 'Een IPA.', smaak: 'Fruitig.', gebrouwenMet: ['gerst'], ibu: null, palet };
const bier = (over: Partial<BierRij> = {}): BierRij => ({
    id: 'b', naam: 'Proefhuis · Testbier', slug: 'testbier', type: 'bier', alcohol_pct: '6.5', winkelprijs_incl_cents: 300, actief: true, goedgekeurd: { proefkaart: { op: '2026-12-29' } },
    kenmerken: { brouwerij: 'Proefhuis', stijl: 'IPA', verpakking: { soort: 'blik', cl: 44 }, proefkaart: kaart }, ...over,
});
const artikel = (over = {}) => ({ slug: 'testbier-kassa', eenheid: 'per stuk', prijs_cents: 350, actief: true, publiek: false, website_slug: 'testbier', website_factor: null, ...over });

describe('schapkaartje voor een bier uit de winkel', () => {
    it('neemt de prijs van de kassa, de naam zonder brouwerij en de landcode', () => {
        const u = bierkaartje(bier(), [artikel()]);
        expect(u).toEqual({ kaart: { naam: 'Testbier', brouwerij: 'Proefhuis', land: 'NL', stijl: 'IPA', alc: 6.5, inhoud: 44, prijs: 3.5, smaak: palet, verhaal: kaart.brouwerij, sinds: null } });
        if ('kaart' in u) expect(kaartjePng(u.kaart).meldingen).toEqual([]);
    });
    it('zonder kassa-artikel geldt de winkelprijs', () => { expect(bierkaartje(bier(), [])).toMatchObject({ kaart: { prijs: 3 } }); });
    it('mist er iets, dan geen kaartje maar wat er mist', () => {
        expect(bierkaartje(bier({ goedgekeurd: {}, winkelprijs_incl_cents: null }), [])).toEqual({ mist: ['een goedgekeurde proefkaart', 'de prijs'] });
        expect(bierkaartje(bier({ kenmerken: { brouwerij: 'Proefhuis', stijl: 'IPA', verpakking: null } }), [artikel()])).toEqual({ mist: ['het smaakpalet'] });
    });
    it('een lang verhaal stopt na een hele zin', () => {
        const zin = 'Deze brouwerij maakt al heel lang bier in een oude schuur aan de rand van het dorp.';
        const v = verhaalVoorKaartje(Array(6).fill(zin).join(' '));
        expect(v.endsWith('dorp.')).toBe(true);
        expect(v.length).toBeLessThan(zin.length * 6);
        expect(verhaalVoorKaartje('Brouwerij Gebr. Proef staat in Assen.')).toBe('Brouwerij Gebr. Proef staat in Assen.');
        expect(verhaalVoorKaartje('woord '.repeat(80))).toBe('');
    });
});
