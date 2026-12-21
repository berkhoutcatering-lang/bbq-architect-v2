import { describe, expect, it } from 'vitest';
import { isElingsBestelbevestiging, leesBestelbevestiging, stukprijsCents, zoekBijElings } from './elings';

// Uit de echte bestelbevestiging C-6829 (14 dec 2026), ingekort.
const MAIL = `Elings Craftbeer Company

Bestel C-6829

Besteloverzicht
---------------

Mangofeber DIPA × 1

20×33CL

€43,68

In The Steep - DDH Strata × 1

12×44CL

€49,35

Y'all'd've Loved It × 1

12×44CL

€42,47

Tank 7 × 4

24×33CL

€204,40

Subtotaal

€799,82`;

describe('Elings bestelbevestiging', () => {
    it('herkent alleen de bestelbevestiging', () => {
        expect(isElingsBestelbevestiging('no-reply@elingscraftbeerdrinks.nl', 'Bestelbevestiging (C-6829) - Elings Craftbeer Company')).toBe(true);
        expect(isElingsBestelbevestiging('no-reply@elingscraftbeerdrinks.nl', 'Je bestelling is onderweg — order VOR26-30435')).toBe(false);
        expect(isElingsBestelbevestiging('info@andere.nl', 'Bestelbevestiging')).toBe(false);
    });
    it('leest naam, dozen, verpakking en prijs', () => {
        const r = leesBestelbevestiging(MAIL);
        expect(r.map((x) => x.naam)).toEqual(['Mangofeber DIPA', 'In The Steep - DDH Strata', "Y'all'd've Loved It", 'Tank 7']);
        expect(r[1]).toEqual({ naam: 'In The Steep - DDH Strata', dozen: 1, stuksPerDoos: 12, inhoudCl: 44, totaalCents: 4935 });
        expect(r[3].dozen).toBe(4);
    });
    it('rekent de stukprijs uit, ook bij meer dozen', () => {
        const r = leesBestelbevestiging(MAIL);
        expect(stukprijsCents(r[1])).toBe(411);  // 49,35 / 12
        expect(stukprijsCents(r[3])).toBe(213);  // 204,40 / (4 × 24)
    });
});

describe('zoekBijElings', () => {
    // Vorm zoals de Elings-winkel antwoordt (opgehaald 20 dec 2026).
    const nep = async (url: string) => {
        if (url.includes('/search/suggest.json')) return { resources: { results: { products: [
            { title: 'In The Steep - DDH Strata', handle: 'outer-range-brewing-co-in-the-steep-ddh-strata-blik-12x44cl-017411' },
            { title: 'In the Steep', handle: 'outer-range-brewing-co-in-the-steep-ipa-blik-12x44cl-007825' },
        ] } } };
        if (url.endsWith('in-the-steep-ddh-strata-blik-12x44cl-017411.js')) return {
            title: 'In The Steep - DDH Strata', vendor: 'Outer Range Brewing Co.', tags: ['NEW ENG / HAZY IPA'],
            handle: 'outer-range-brewing-co-in-the-steep-ddh-strata-blik-12x44cl-017411',
            images: ['//cdn.shopify.com/s/files/1/0895/5546/8626/files/017411_OuterRange_InTheSteepDDHStrata_44CL_BLIK.jpg?v=1792489923'],
            variants: [{ barcode: '850074928430', sku: '017411' }],
        };
        throw new Error('onverwacht: ' + url);
    };
    it('vindt het juiste bier, niet de broer met bijna dezelfde naam', async () => {
        const p = await zoekBijElings('In The Steep - DDH Strata', nep, { inhoudCl: 44 });
        expect(p).toMatchObject({
            brouwerij: 'Outer Range Brewing Co.', stijl: 'NEW ENG / HAZY IPA', artikelnr: '017411', verpakking: 'blik',
        });
        expect(p).not.toHaveProperty('ean'); // barcode blijft leeg tot de scan van Mathijs
        expect(p!.fotoUrl).toMatch(/^https:\/\/cdn\.shopify\.com\/.+017411/);
    });
    it('geeft null als niets precies past', async () => {
        expect(await zoekBijElings('In The Steep DDH', nep)).toBeNull();
    });
});
