import { describe, expect, it } from 'vitest';
import { besteNamen, lijktOp, zoekBegins, type BekendeNaam } from './namen';

const k = (naam: string, telefoon: string | null = null, laatst: string | null = null): BekendeNaam => ({ naam, telefoon, bron: laatst ? 'bestelling' : 'klanten', laatst });
const BEKEND = [k('Mirjam Berkhof', '0612345678', '2026-11-20'), k('Henk Bakker'), k('Hoekstra'), k('Jan de Vries', '0611223344'), k('Corine'), k('Van der Molen')];

describe('lijktOp', () => {
    it('een gelijke naam past helemaal', () => {
        expect(lijktOp('Hoekstra', 'Hoekstra')).toBe(1);
    });
    it('"Bericht" lijkt op Berkhof, niet op Hoekstra', () => {
        expect(lijktOp('Bericht', 'Mirjam Berkhof')).toBeGreaterThan(0.5);
        expect(lijktOp('Bericht', 'Hoekstra')).toBeLessThan(0.5);
    });
    it('accenten en volgorde maken niet uit', () => {
        expect(lijktOp('Berkhof Mirjam', 'Mirjam Berkhof')).toBe(1);
        expect(lijktOp('Marielle Bakker', 'Mariëlle Bakker')).toBe(1);
    });
});

describe('besteNamen', () => {
    it('"Bericht Miranda" geeft Mirjam Berkhof bovenaan, met telefoon', () => {
        const uit = besteNamen('Bericht Miranda', BEKEND);
        expect(uit[0]).toMatchObject({ naam: 'Mirjam Berkhof', telefoon: '0612345678' });
        expect(uit.map((n) => n.naam)).not.toContain('Hoekstra');
    });
    it('dezelfde naam één keer; de telefoon blijft bewaard', () => {
        const uit = besteNamen('Vries', [k('Jan de Vries', '0611223344'), k('jan de vries', null, '2026-12-01')]);
        expect(uit).toHaveLength(1);
        expect(uit[0]).toMatchObject({ telefoon: '0611223344', laatst: '2026-12-01' });
    });
});

describe('zoekBegins', () => {
    it('de eerste drie letters van elk woord, korte woordjes niet', () => {
        expect(zoekBegins('Jan van der Molen')).toEqual(['jan', 'van', 'der', 'mol']);
        expect(zoekBegins('Mariëlla')).toEqual(['mar']);
    });
});
