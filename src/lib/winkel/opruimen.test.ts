import { describe, expect, it } from 'vitest';
import { afTeBoeken, opruimRijen, schoonZin } from './opruimen';
import type { DatumGroep, StukRij } from './afdelingen';

const groep = (product_id: string, tht: string, ids: string[], urgentie: DatumGroep['urgentie'] = 'over') =>
    ({ product_id, naam: `Proef ${product_id}`, tht, urgentie, stuks: ids.map((id) => ({ id }) as StukRij) });
const rijen = opruimRijen([groep('b', '2026-12-10', ['b2']), groep('b', '2026-12-01', ['b0', 'b1']), groep('a', '2026-12-05', ['a0']), groep('a', '2027-01-05', ['a9'], 'later')]);

describe('schoon tellen', () => {
    it('telt per product, oudste eerst, en alleen wat over de datum is', () => {
        expect(rijen).toEqual([
            { product_id: 'a', naam: 'Proef a', stukIds: ['a0'], oudste: '2026-12-05', nieuwste: '2026-12-05' },
            { product_id: 'b', naam: 'Proef b', stukIds: ['b0', 'b1', 'b2'], oudste: '2026-12-01', nieuwste: '2026-12-10' },
        ]);
    });
    it('doet niets met een leeg of onleesbaar vakje', () => {
        expect(afTeBoeken(rijen, {})).toEqual({ ids: [], producten: 0, meer: [] });
        expect(afTeBoeken(rijen, { a: ' ', b: '-1' }).ids).toEqual([]);
        expect(afTeBoeken(rijen, { b: '1,5' }).ids).toEqual([]);
    });
    it('laat staan wat er nog ligt en haalt de oudste eraf', () => {
        expect(afTeBoeken(rijen, { a: '0', b: '1' })).toEqual({ ids: ['a0', 'b0', 'b1'], producten: 2, meer: [] });
        expect(afTeBoeken(rijen, { b: '3' })).toEqual({ ids: [], producten: 1, meer: [] });
    });
    it('boekt niets als er meer ligt dan bekend is', () => expect(afTeBoeken(rijen, { b: '4' })).toEqual({ ids: [], producten: 0, meer: ['Proef b'] }));
    it('telt alleen wat echt van de lijst ging', () => {
        expect(schoonZin({ afgeboekt: 1, alWeg: 0 })).toBe('1 pakje van de lijst.');
        expect(schoonZin({ afgeboekt: 12, alWeg: 2 })).toBe('12 pakjes van de lijst. 2 waren er intussen al af.');
    });
});
