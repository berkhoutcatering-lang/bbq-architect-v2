import { describe, expect, it } from 'vitest';
import { etiketRegels, leesGram, meelopers, voorstelUitRecept, type EtiketData, type EtiketProduct, type Kaart } from './gegevens';

const kaart = (over: Partial<Kaart>): Kaart => ({ id: 'k', naam: 'Saus', etiketnaam: 'saus', ingredienten: 'water, melk', bevat: ['melk'], kan_bevatten: [], bevestigd: true, bevestigd_at: '2027-01-01', leverancier: null, artikelnummer: null, supplier_product_id: null, component_id: null, bron_soort: 'verpakking', bron_url: null, ...over });
const product = (over: Partial<EtiketProduct>): EtiketProduct => ({ id: 'p', naam: 'Nek met saus', opGewicht: true, ingredienten: [], allergenen: [], onderdelen: [{ naam: 'saus', gram: null, kaart_id: 'k', component_id: null }], gezet: null, ...over });
const data = (p: EtiketProduct, k = kaart({})): EtiketData => ({ klaar: true, producten: [p], kaarten: [k], bouwstenen: [] });
const oud = { ingredienten: ['saus (water)'], allergenen: ['geen'] };

describe('meelopers', () => {
    it('een etiket dat uit de receptuur kwam loopt mee', () => {
        const m = meelopers(data(product({ ...oud, gezet: oud })));
        expect(m.zet.map((r) => r.uitkomst.etiket.allergenen)).toEqual([['melk']]);
        expect(m.wacht).toEqual([]);
    });
    it('een etiket dat je zelf veranderde blijft staan', () => {
        expect(meelopers(data(product({ ingredienten: ['mijn tekst'], allergenen: [], gezet: oud }))).zet).toEqual([]);
        expect(meelopers(data(product({ ...oud }))).zet).toEqual([]);
    });
    it('staat het al goed, dan gebeurt er niets', () => {
        const goed = etiketRegels(data(product({})))[0]!.uitkomst.etiket;
        expect(meelopers(data(product({ ...goed, gezet: goed })))).toEqual({ zet: [], wacht: [] });
    });
    it('niet meer bevestigd: het etiket blijft staan en wacht op jou', () => {
        expect(meelopers(data(product({ ...oud, gezet: oud }), kaart({ bevestigd: false })))).toEqual({ zet: [], wacht: ['Nek met saus'] });
    });
});

describe('voorstelUitRecept', () => {
    it('leest beide schrijfwijzen en rekent alleen echte gewichten om', () => {
        expect(voorstelUitRecept([{ naam: 'zout', gram: 20 }, { name: 'suiker', qty: 0.5, unit: 'kg' }, { name: 'ei', qty: 2, unit: 'stuks' }, 'peper', { naam: '' }, null])).toEqual([
            { naam: 'zout', gram: 20 }, { naam: 'suiker', gram: 500 }, { naam: 'ei', gram: null }, { naam: 'peper', gram: null },
        ]);
        expect(voorstelUitRecept(null)).toEqual([]);
    });
});

it('leesGram: een punt voor duizend is geen komma', () => {
    expect(['1.000', '1000', '1,5', '2.5', '', 'veel', '0', '-3'].map(leesGram)).toEqual([1000, 1000, 1.5, 2.5, null, null, null, null]);
});
