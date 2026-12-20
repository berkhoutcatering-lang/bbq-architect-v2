import { describe, expect, it } from 'vitest';
import { drankLeverancier, leesRegel, maakPlan, prijsVoorstel, sleutel, zoekProduct } from './drankketen';

/* Echte regels van de facturen van Vrolijcke Joncker (december 2026), zoals de bonnenlezer ze gaf. */
const JONCKER = [
    { naam: 'Kessemus (Quadrupel 9,4%) 33cl blik doos van 24 stuks', unit: 'stuks', prijs: 51.6, aantal: 0.5, btw_pct: 21 },
    { naam: 'Kessemus statiegeld blik', unit: 'stuks', prijs: 0.15, aantal: 36, btw_pct: 0 },
    { naam: "Shepard's Haze (Triple NEIPA 10%) 44cl blik doos van 24 stuks", unit: 'stuks', prijs: 76, aantal: 0.5, btw_pct: 21 },
    { naam: 'Planet of Mosaic (NEIPA 7,6%) fust á 20 liter', unit: 'stuks', prijs: 110, aantal: 0.5, btw_pct: 21 },
    { naam: 'Blonde Joncker', unit: 'stuks', prijs: 1.76, aantal: 12, btw_pct: 21 },
    { naam: 'Nuchtere Joncker', unit: 'stuks', prijs: 1.56, aantal: 24, btw_pct: 9 },
    { naam: 'Rode Joncker (correctie factuur 26224)', unit: 'stuks', prijs: -0.04, aantal: 12, btw_pct: 21 },
];

describe('leesRegel', () => {
    it('leest een doos: stukprijs, aantal stuks, stijl, alcohol, inhoud', () => {
        expect(leesRegel(JONCKER[0])).toMatchObject({
            soort: 'drank', naam: 'Kessemus', stijl: 'Quadrupel', alcoholPct: 9.4, inhoudCl: 33,
            verpakking: 'blik', stuksPerDoos: 24, stukprijsExclCents: 215, aantalStuks: 12, btwPct: 21,
        });
    });
    it('leest een losse fles zonder extra gegevens', () => {
        expect(leesRegel(JONCKER[4])).toMatchObject({ soort: 'drank', naam: 'Blonde Joncker', stijl: null, alcoholPct: null, stukprijsExclCents: 176, aantalStuks: 12 });
    });
    it('herkent statiegeld, fust en correcties', () => {
        expect(leesRegel(JONCKER[1]).soort).toBe('statiegeld');
        expect(leesRegel(JONCKER[3]).soort).toBe('fust');
        expect(leesRegel(JONCKER[6]).soort).toBe('correctie');
    });
    it('een 0.0 met 9% btw is nog steeds drank', () => {
        expect(leesRegel(JONCKER[5])).toMatchObject({ soort: 'drank', btwPct: 9 });
    });
});

describe('prijsVoorstel', () => {
    it('40% marge excl. btw, naar boven op een kwartje', () => {
        expect(prijsVoorstel(176, 21)).toBe(375);
        expect(prijsVoorstel(215, 21)).toBe(450);
        expect(prijsVoorstel(156, 9)).toBe(300);
    });
});

describe('zoekProduct', () => {
    const producten = [
        { id: 'a', naam: 'Vrolijcke Joncker · Blonde Joncker', type: 'bier' },
        { id: 'b', naam: 'Tank 7', type: 'bier' },
        { id: 'c', naam: 'Malle Joncker', type: 'bier' },
    ];
    it('vindt een product na de punt', () => {
        expect(zoekProduct('Blonde Joncker', producten)?.id).toBe('a');
    });
    it('vindt niets bij een nieuw bier', () => {
        expect(zoekProduct('Kessemus', producten)).toBeNull();
    });
    it('sleutel negeert hoofdletters, accenten en inhoud', () => {
        expect(sleutel('Café Brûlé 33cl BLIK')).toBe('cafe brule');
    });
});

describe('maakPlan', () => {
    it('slaat statiegeld, fust en correcties over en markeert te dure bieren', () => {
        const plan = maakPlan(JONCKER, [{ id: 'a', naam: 'Blonde Joncker', type: 'bier' }]);
        expect(plan.map((p) => p.actie)).toEqual(['nieuw', 'overslaan', 'nieuw', 'overslaan', 'bekend', 'nieuw', 'overslaan']);
        expect(plan[2].let_op[0]).toMatch(/boven € 5/);
        expect(plan[0].ontbreekt).not.toContain('alcohol_en_stijl');
        expect(plan[5].ontbreekt).toContain('alcohol_en_stijl');
        expect(plan[4].productId).toBe('a');
    });
});

describe('drankLeverancier', () => {
    it('herkent leveranciers op naam of adres', () => {
        expect(drankLeverancier('Administratie Vrolijcke Joncker', 'administratie@vrolijckejoncker.nl')).toBe('Vrolijcke Joncker');
        expect(drankLeverancier(null, 'jan@brouwerijdemeteoor.nl')).toBe('De Meteoor');
        expect(drankLeverancier('Kroon Vlees', null)).toBeNull();
    });
});

describe('zoekProduct met echte namen uit de winkel (december 2026)', () => {
    const producten = [
        { id: 'k1', naam: 'De Meteoor · Kessemus', type: 'bier' },
        { id: 'k2', naam: 'De Meteoor Kessemus Quadrupel', type: 'bier' },
        { id: 'k3', naam: 'De Meteoor · Kessemus Whisky Infused', type: 'bier' },
        { id: 'k4', naam: 'De Meteoor Kessemus Whisky Infused', type: 'bier' },
        { id: 'j1', naam: 'Vrolijcke Joncker Blonde Joncker', type: 'bier' },
        { id: 'j2', naam: 'Vrolijcke Joncker · Baggelsteker Blond', type: 'bier' },
        { id: 'q1', naam: 'De Kwint · Losbol Blond', type: 'bier' },
    ];
    it('koppelt op het deel na de punt, ook als er een dubbele variant bestaat', () => {
        expect(zoekProduct('Kessemus', producten)?.id).toBe('k1');
        expect(zoekProduct('Kessemus Whisky Infused', producten)?.id).toBe('k3');
    });
    it('koppelt een naam zonder punt op een uniek deel', () => {
        expect(zoekProduct('Blonde Joncker', producten)?.id).toBe('j1');
        expect(zoekProduct('Baggelsteker blond', producten)?.id).toBe('j2');
    });
    it('koppelt de volledige naam met brouwerij', () => {
        expect(zoekProduct('De Kwint Losbol Blond', producten)?.id).toBe('q1');
    });
});

describe('zoekProduct koppelt nooit op alleen de brouwerij', () => {
    it('een nieuw bier van dezelfde brouwerij blijft nieuw', () => {
        const p = [{ id: 'q1', naam: 'De Kwint · Losbol Blond', type: 'bier' }];
        expect(zoekProduct('De Kwint Mafkees Nieuw', p)).toBeNull();
        expect(zoekProduct('De Kwint', p)).toBeNull();
    });
});
