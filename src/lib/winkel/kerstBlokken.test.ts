import { describe, expect, it } from 'vitest';
import { extraRegel, volgendeAfhaaldag } from './kerstBlokken';
import type { DagTotaal } from './kerstTellen';

const dag = (d: string, x: Partial<DagTotaal> = {}): DagTotaal => ({
    dag: d, orders: 0, personen: 0, vega: 0, gewoon: 0, bier: 0, wijn: 0, cremant: 0, champagne: 0, dozen: 0,
    totaalCenten: 0, openCenten: 0, onzeker: 0, opgehaald: 0, ...x,
});

describe('volgendeAfhaaldag', () => {
    const dagen = [dag('2026-12-23'), dag('2026-12-24', { orders: 3 }), dag('2026-12-25', { orders: 1 })];

    it('kiest de eerste dag vanaf vandaag met bestellingen en telt de dagen ertussen', () => {
        expect(volgendeAfhaaldag(dagen, '2026-12-10')).toEqual({ dag: '2026-12-24', over: 14 });
    });

    it('telt vandaag zelf mee als afhaaldag', () => {
        expect(volgendeAfhaaldag(dagen, '2026-12-24')).toEqual({ dag: '2026-12-24', over: 0 });
    });

    it('slaat voorbije dagen over', () => {
        expect(volgendeAfhaaldag(dagen, '2026-12-25')).toEqual({ dag: '2026-12-25', over: 0 });
    });

    it('geeft null als er niets meer af te halen valt', () => {
        expect(volgendeAfhaaldag(dagen, '2026-12-26')).toBeNull();
    });
});

describe('extraRegel', () => {
    it('noemt alleen wat er is, met enkelvoud en meervoud', () => {
        expect(extraRegel(dag('x', { bier: 1, wijn: 2, cremant: 0, champagne: 3 })))
            .toBe('1 bierproeverij · 2 wijnproeverijen · 3 flessen champagne');
    });

    it('is leeg zonder proeverijen of flessen', () => {
        expect(extraRegel(dag('x'))).toBe('');
    });
});
