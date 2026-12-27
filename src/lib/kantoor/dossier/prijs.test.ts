/** Prijs van een levering. Alle bedragen zijn verzonnen. */
import { describe, expect, it } from 'vitest';
import { kortingsvraag, kostprijzenVanFactuur, statiegeld, vergelijkInkoop, type Kostregel } from './prijs';

describe('statiegeld (PRIJS-52)', () => {
    it('onbekend is niet nul: dan nog niet naar de kassa', () => {
        for (const leeg of [null, undefined]) expect(statiegeld(leeg)).toEqual({ cents: null, bonregel: null, naarKassa: false, openPunt: 'statiegeld onbekend' });
    });
    it('nul is een antwoord, en geeft geen bonregel', () => expect(statiegeld(0)).toEqual({ cents: 0, bonregel: null, naarKassa: true, openPunt: null }));
    it('een bedrag krijgt een eigen regel op de bon', () => expect(statiegeld(15).bonregel).toEqual({ naam: 'Statiegeld', cents: 15 }));
    it('min, halve centen en geen getal gaan niet door', () => {
        for (const fout of [-15, 12.5, NaN]) expect(statiegeld(fout)).toMatchObject({ cents: null, naarKassa: false, openPunt: 'statiegeld klopt niet' });
    });
});

describe('kostprijzenVanFactuur (PRIJS-03)', () => {
    const r = (nr: number, o: Partial<Kostregel> = {}): Kostregel => ({ nr, stukCents: 100, stuks: 10, regelCents: 1000, ...o });
    it('verdeelt de vracht naar het bedrag van de regel, tot op de cent', () => {
        const uit = kostprijzenVanFactuur([r(1), r(2, { stukCents: 150, stuks: 20, regelCents: 3000 })], 200);
        expect(uit.get(1)).toEqual({ exact: 105, vrachtCents: 5, onbekend: [] });
        expect(uit.get(2)).toEqual({ exact: 157.5, vrachtCents: 7.5, onbekend: [] });
    });
    it('zonder vracht blijft de inkoop staan, ook als er een regeltotaal mist', () => {
        expect(kostprijzenVanFactuur([r(1), r(2, { regelCents: null })], 0).get(1)).toEqual({ exact: 100, vrachtCents: 0, onbekend: [] });
    });
    it.each([
        ['vracht onbekend', [r(1)], null], ['een regeltotaal mist', [r(1), r(2, { regelCents: null })], 200],
        ['het aantal is onbekend', [r(1, { stuks: null })], 200], ['alles was gratis', [r(1, { regelCents: 0 })], 200],
    ])('%s: de vracht blijft zichtbaar onbekend en wordt geen nul', (_, regels, vracht) => {
        expect(kostprijzenVanFactuur(regels, vracht).get(1)).toEqual({ exact: 100, vrachtCents: null, onbekend: ['vracht'] });
    });
    it('zonder inkoop geen kostprijs, ook niet met alleen de vracht', () => {
        expect(kostprijzenVanFactuur([r(1, { stukCents: null })], 200).get(1)).toEqual({ exact: null, vrachtCents: 20, onbekend: ['inkoopprijs'] });
    });
});

it('vergelijkInkoop (PRIJS-04): eerste keer, gelijk, anders en onbekend zijn vier dingen', () => {
    expect(vergelijkInkoop(180, null)).toEqual({ soort: 'eerste' });
    expect(vergelijkInkoop(180, 180)).toEqual({ soort: 'gelijk' });
    expect(vergelijkInkoop(189, 180)).toEqual({ soort: 'anders', cents: 9, pct: 5 });
    expect(vergelijkInkoop(170, 180)).toEqual({ soort: 'anders', cents: -10, pct: -5.6 });
    expect(vergelijkInkoop(170, 0)).toEqual({ soort: 'anders', cents: 170, pct: null });
    expect(vergelijkInkoop(null, 180)).toEqual({ soort: 'onbekend' });
});

it('kortingsvraag (PRIJS-02): alleen een vraag als er korting is, en de gewone prijs blijft de basis', () => {
    expect(kortingsvraag({ naam: 'Testblond', kortingCents: null, kortingPct: 0 })).toBeNull();
    expect(kortingsvraag({ naam: 'Testblond', kortingPct: 7.5 })).toBe('Op Testblond zit 7,5% korting. Is dat een actie, of blijft het zo? Het kantoor rekent met de gewone prijs.');
    expect(kortingsvraag({ naam: null, kortingCents: -500 })).toContain('Op deze factuur zit € 5,00 korting.');
    expect(kortingsvraag({ naam: 'Testblond', kortingCents: 432, kortingPct: 10 })).toContain('10% en € 4,32');
});
