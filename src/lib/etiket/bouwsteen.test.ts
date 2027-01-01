import { describe, expect, it } from 'vitest';
import { allergenenRegel, bouwsteenAllergenen } from './bouwsteen';
import type { Bronnen, Productkaart } from './berekenen';

const kaart = (bevestigd: boolean, bevat: string[] = ['melk'], kan: string[] = []): Productkaart => ({ id: 'k', naam: 'Saus', etiketnaam: 'saus', ingredienten: null, bevat, kan_bevatten: kan, bevestigd });
const leeg: Bronnen = { kaarten: new Map(), recepturen: new Map() };
const met = (k: Productkaart): Bronnen => ({ kaarten: new Map([['k', k]]), recepturen: new Map([[1, { naam: 'mix', onderdelen: [{ naam: 'saus', gram: null, kaart_id: 'k', component_id: null }] }]]) });

describe('keukensticker', () => {
    it('niets ingevuld is niet bekend, nooit geen', () => {
        expect(allergenenRegel(bouwsteenAllergenen(1, leeg, null, []))).toBe('Allergenen: nog niet bekend');
    });
    it('een voorstel van AI telt niet', () => {
        expect(allergenenRegel(bouwsteenAllergenen(1, leeg, null, [{ label: 'Gluten', bevestigd: false }]))).toBe('Allergenen: nog niet bekend');
        expect(allergenenRegel(bouwsteenAllergenen(1, leeg, null, [{ label: 'Gluten', bevestigd: true }]))).toBe('Allergenen: Gluten');
    });
    it('uit de receptuur, en eerlijk als die nog niet is nagekeken', () => {
        expect(allergenenRegel(bouwsteenAllergenen(1, met(kaart(true)), null, []))).toBe('Allergenen: melk');
        expect(allergenenRegel(bouwsteenAllergenen(1, met(kaart(false)), null, []))).toBe('Allergenen: melk (nog niet alles nagekeken)');
        expect(allergenenRegel(bouwsteenAllergenen(1, met(kaart(true, [])), null, []))).toBe('Allergenen: geen');
        expect(allergenenRegel(bouwsteenAllergenen(1, met(kaart(true, [], ['soja'])), null, []))).toBe('Allergenen: geen; kan bevatten: soja');
    });
    it('een ingekochte bouwsteen leest zijn eigen kaart', () => {
        const k = kaart(true);
        expect(bouwsteenAllergenen(9, { kaarten: new Map([['k', k]]), recepturen: new Map() }, k, []).allergenen).toEqual(['melk']);
    });
});
