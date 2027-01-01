import { describe, expect, it } from 'vitest';
import { besteGerecht, bouwAnalyse, deelIn } from './bcgAnalysis';

const g = (naam: string, popularity: number, foodcostPP: number) => ({ naam, popularity, foodcostPP });
const vak = (rij: ReturnType<typeof g>[]) => Object.fromEntries(deelIn(rij).gerechten.map((d) => [d.naam, d.quadrant]));

describe('gerechten indelen', () => {
    it('vaak gekozen en weinig kosten is een winnaar, andersom een verliezer', () => {
        expect(vak([g('a', 5, 1), g('b', 5, 9), g('c', 1, 1), g('d', 1, 9)])).toEqual({ a: 'star', b: 'plowhorse', c: 'puzzle', d: 'dog' });
    });
    it('nooit gekozen is nooit populair, ook niet als dat het midden is', () => {
        expect(vak([g('a', 0, 1), g('b', 0, 5), g('c', 0, 9)])).toEqual({ a: 'puzzle', b: 'puzzle', c: 'dog' });
    });
    it('kan met niets om', () => expect(deelIn([])).toMatchObject({ gerechten: [], grensPop: 1 }));
});

describe('vanuit de database', () => {
    const rij = (id: number, kostprijs_pp: number | null, verkoopprijs: number | null = null) => ({ id, naam: `Proef ${id}`, gang_slug: 'bite', kostprijs_pp, verkoopprijs, ingredient_costs: [] });
    const uit = bouwAnalyse([rij(1, 2), rij(2, 4, 16), rij(3, null)], [], [], []);
    it('slaat een onbekende kostprijs over en geeft alleen een marge bij een eigen prijs', () => {
        expect(uit.gerechten.map((d) => [d.id, d.foodcostPP, d.eigenMargePct])).toEqual([[1, 2, null], [2, 4, 75]]);
    });
    it('zet niemand voorop als er niets gekozen is', () => expect(besteGerecht(uit.gerechten)).toBeNull());
    it('zet de vaakst gekozen winnaar voorop, bij gelijk de voordeligste', () => {
        const d = (id: number, popularity: number, foodcostPP: number) => ({ id, naam: `${id}`, gang_slug: 'bite', popularity, foodcostPP, eigenMargePct: null, quadrant: 'star' as const });
        expect(besteGerecht([d(1, 3, 2), d(2, 5, 4), d(3, 5, 1)])?.id).toBe(3);
    });
});
