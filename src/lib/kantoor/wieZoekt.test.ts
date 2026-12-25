import { describe, expect, it } from 'vitest';
import { GEREEDSCHAP } from '@/lib/souschef/gereedschap';
import { heeftVraagbalk, wieZoekt } from './wieZoekt';

describe('wieZoekt', () => {
    it('elk gereedschap van het gesprek hoort bij een kamer', () => {
        expect(GEREEDSCHAP.map((g) => g.name).filter((n) => !wieZoekt(n))).toEqual([]);
    });
    it('onbekend of niets: geen kamer', () => {
        expect(wieZoekt(undefined)).toBeNull();
        expect(wieZoekt('bestaat_niet')).toBeNull();
        expect(wieZoekt('btw')).toMatchObject({ kamer: { id: 'cijfers' }, zoekt: 'Rekent de btw uit' });
    });
});

describe('heeftVraagbalk', () => {
    it('overal, behalve in de hal, in het gesprek zelf en in schermvullende editors', () => {
        for (const p of ['/facturen', '/kantoor', '/kantoor/ruimte/cijfers', '/voorraad/ontvangst', '/offertes/12']) expect(heeftVraagbalk(p), p).toBe(true);
        for (const p of ['/', '/kantoor/gesprek', '/template-editor/3', '/offertes/12/menukaart-editor', '/ai-chat']) expect(heeftVraagbalk(p), p).toBe(false);
    });
});
