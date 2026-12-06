import { describe, expect, it } from 'vitest';
import { bundel, vakGroep, type Plank } from './werklijst';

const CHARC = 'charc', LUXE = 'luxe', HAPJES = 'hapjes';
const vak = (naam: string, hoeveelheid: number, eenheid: string) => ({ naam, hoeveelheid, eenheid });
const charcVakken = [
    vak('Ham, soort 1', 20, 'gram'), vak('Ham, soort 2', 20, 'gram'), vak('Ham, soort 3', 20, 'gram'),
    vak('Kaas, soort 1', 25, 'gram'), vak('Kaas, soort 2', 25, 'gram'), vak('Kaas, soort 3', 25, 'gram'),
    vak('Droge worst', 15, 'gram'),
];
const PLANKEN: Plank[] = [
    { artikel_id: CHARC, naam: 'Charcuterie', vakken: charcVakken },
    { artikel_id: LUXE, naam: 'Charcuterie de luxe', vakken: [...charcVakken, vak('Brie, puntje', 0.25, 'stuk'), vak("Pico's", 25, 'gram')] },
    { artikel_id: HAPJES, naam: 'Hapjesplank', vakken: ['Blokje kaas', 'Honeypop stick', 'Gehaktballetje', 'Buikspek', 'Leverworst', 'Rolletje ham', 'Droge worst, hapje', 'Fuet, hapje'].map((n) => vak(n, 1, 'stuk')) },
];
const bon = (nr: number, artikel_id: string, personen: number, wens = '') => ({ nummer: `HB-${nr}`, naam: `Klant ${nr}`, artikel_id, personen, wens });

describe('vakGroep', () => {
    it('voegt soorten samen', () => {
        expect(vakGroep('Ham, soort 2')).toBe('Ham');
        expect(vakGroep('Droge worst')).toBe('Droge worst');
        expect(vakGroep('Fuet, hapje')).toBe('Fuet, hapje');
    });
});

describe('bundel', () => {
    it('2 bonnen Charcuterie à 6', () => {
        const w = bundel({ planken: PLANKEN, bonnen: [bon(1, CHARC, 6), bon(2, CHARC, 6)] });
        expect(w.totalen.find((t) => t.vak === 'Ham')).toEqual({ vak: 'Ham', soorten: 3, per_soort: 240, eenheid: 'gram', planken: ['Charcuterie'] });
        expect(w.totalen.find((t) => t.vak === 'Kaas')?.per_soort).toBe(300);
        expect(w.perBon[0].vakken.find((v) => v.vak === 'Ham')).toEqual({ vak: 'Ham', soorten: 3, per_soort: 120, eenheid: 'gram' });
    });
    it('ham uit Charcuterie en de luxe samen snijden', () => {
        const w = bundel({ planken: PLANKEN, bonnen: [bon(1, CHARC, 4), bon(2, LUXE, 6)] });
        expect(w.totalen.find((t) => t.vak === 'Ham')?.per_soort).toBe(200);
        expect(w.totalen.find((t) => t.vak === 'Ham')?.planken).toEqual(['Charcuterie', 'Charcuterie de luxe']);
    });
    it('brie per plank naar boven afgerond', () => {
        const w = bundel({ planken: PLANKEN, bonnen: [1, 4, 5, 6].map((p, i) => bon(i + 1, LUXE, p)) });
        expect(w.perBon.map((b) => b.vakken.find((v) => v.vak === 'Brie, puntje')?.per_soort)).toEqual([1, 1, 2, 2]);
    });
    it('hapjesplank 10 personen = 8 hapjes × 10', () => {
        const w = bundel({ planken: PLANKEN, bonnen: [bon(1, HAPJES, 10)] });
        expect(w.totalen).toHaveLength(8);
        expect(w.totalen.every((t) => t.per_soort === 10 && t.eenheid === 'stuk')).toBe(true);
    });
    it('geen bonnen, of bon zonder plank', () => {
        expect(bundel({ planken: PLANKEN, bonnen: [] })).toEqual({ totalen: [], perBon: [] });
        expect(bundel({ planken: PLANKEN, bonnen: [bon(1, 'kerst-box', 4)] })).toEqual({ totalen: [], perBon: [] });
    });
    it('wens blijft bij de bon', () => {
        const w = bundel({ planken: PLANKEN, bonnen: [bon(1, CHARC, 6, 'jong kaasje')] });
        expect(w.perBon[0]).toMatchObject({ wens: 'jong kaasje', plank: 'Charcuterie' });
    });
});
