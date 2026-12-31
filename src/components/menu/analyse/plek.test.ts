import { expect, it } from 'vitest';
import { plekInHelft, plekOnderGrens } from './plek';

it('een stip valt altijd in de helft van zijn kant en binnen de rand', () => {
    for (const [grens, max] of [[0, 1], [3, 12], [55, 80], [7, 7]]) {
        for (let w = 0; w <= max; w += max / 20) {
            const p = plekInHelft(w, grens, max);
            expect(p).toBeGreaterThan(0.02);
            expect(p).toBeLessThan(0.98);
            expect(p > 0.5).toBe(w >= grens);
        }
    }
});

it('bij kosten staat goedkoop boven: tot en met de grens in de bovenste helft', () => {
    for (const [grens, max] of [[0, 0], [2, 9], [3, 3]]) {
        for (let w = 0; w <= max; w += Math.max(1, max / 20)) {
            const p = plekOnderGrens(w, grens, max);
            expect(p).toBeGreaterThan(0.02);
            expect(p).toBeLessThan(0.98);
            expect(p < 0.5).toBe(w <= grens);
        }
    }
});
