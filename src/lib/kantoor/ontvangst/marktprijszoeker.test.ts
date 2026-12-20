import { describe, expect, it } from 'vitest';
import { dichtstbijMooi, keurMarkt, kiesPrijs, mediaan } from './marktprijszoeker';

const v = { naam: 'Bier A', brouwer: 'Brouwerij A', inhoudCl: 44 };

describe('Marktprijszoeker', () => {
    it('testgeval van de kaart: drie stukprijzen, het 4-pack telt niet mee, mediaan €3,79', () => {
        const u = keurMarkt({ prijzen: [
            { winkel: 'A', url: 'https://www.a.nl/bier-a', prijs_incl: 3.49, inhoud_cl: 44, stuks: 1 },
            { winkel: 'B', url: 'https://b.nl/p/bier-a', prijs_incl: 3.79, inhoud_cl: 44, stuks: 1 },
            { winkel: 'C', url: 'https://c.be/bier-a', prijs_incl: '3,95', inhoud_cl: 44, stuks: 1 },
            { winkel: 'D', url: 'https://d.nl/4pack', prijs_incl: 13.5, inhoud_cl: 44, stuks: 4 },
        ] }, v);
        expect(u.prijzen).toHaveLength(3);
        expect(u.mediaanCents).toBe(379);
        expect(u.weg[0].reden).toMatch(/pakket/);
    });
    it('Untappd, andere inhoud, niet geopende pagina en dubbele winkel tellen niet', () => {
        const u = keurMarkt({ prijzen: [
            { url: 'https://untappd.com/b/x', prijs_incl: 3, stuks: 1 },
            { url: 'https://a.nl/33cl', prijs_incl: 2.95, inhoud_cl: 33, stuks: 1 },
            { url: 'https://a.nl/44cl', prijs_incl: 3.5, inhoud_cl: 44, stuks: 1 },
            { url: 'https://a.nl/44cl-b', prijs_incl: 3.6, inhoud_cl: 44, stuks: 1 },
            { url: 'https://nooitgezien.nl/x', prijs_incl: 3.7, inhoud_cl: 44, stuks: 1 },
        ] }, v, ['https://a.nl/44cl', 'https://untappd.com/b/x']);
        expect(u.prijzen.map((p) => p.url)).toEqual(['https://a.nl/44cl']);
        expect(u.mediaanCents).toBeNull(); // minder dan twee winkels
    });
    it('mediaan en de dichtstbijzijnde mooie prijs', () => {
        expect(mediaan([349, 395, 379])).toBe(379);
        expect(mediaan([300, 400])).toBe(350);
        expect(dichtstbijMooi(379)).toBe(375);
        expect(dichtstbijMooi(362)).toBe(350);
        expect(dichtstbijMooi(364)).toBe(375);
        expect(dichtstbijMooi(392)).toBe(395);
        expect(dichtstbijMooi(398)).toBe(400);
    });
    it('marktprijs weegt het zwaarst; zonder marktprijs de rekenprijs', () => {
        expect(kiesPrijs({ marktCents: 379, rekenCents: 412 })).toEqual({ prijsCents: 375, grond: 'markt' });
        expect(kiesPrijs({ marktCents: null, rekenCents: 362 })).toEqual({ prijsCents: 350, grond: 'reken' });
    });
});
