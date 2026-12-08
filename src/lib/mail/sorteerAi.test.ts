import { describe, expect, it } from 'vitest';
import { naarMap } from './sorteerAi';

describe('naarMap', () => {
    it('neemt een zekere keuze over', () => {
        expect(naarMap({ map: 'aanvragen', zeker: true, reden: 'Vraagt naar een bbq voor 40 man' })).toEqual({ map: 'aanvragen', reden: 'Vraagt naar een bbq voor 40 man' });
        expect(naarMap({ map: 'overig', zeker: true, reden: 'Reclame' }).map).toBe('overig');
    });
    it('twijfel over Overig wordt Vragen', () => {
        expect(naarMap({ map: 'overig', zeker: false, reden: 'Lijkt reclame' })).toEqual({ map: 'vragen', reden: 'Weet ik niet zeker, daarom in Vragen' });
    });
    it('twijfel tussen gewone mapjes blijft staan', () => {
        expect(naarMap({ map: 'offertes', zeker: false, reden: 'Over een offerte' }).map).toBe('offertes');
    });
    it('rommel of een niet-toegestaan mapje wordt Vragen', () => {
        expect(naarMap(null).map).toBe('vragen');
        expect(naarMap('tekst').map).toBe('vragen');
        expect(naarMap({ map: 'facturen', zeker: true, reden: 'x' }).map).toBe('vragen');
        expect(naarMap({ map: 'verstuurd', zeker: true, reden: 'x' }).map).toBe('vragen');
    });
    it('reden wordt ingekort', () => {
        expect(naarMap({ map: 'vragen', zeker: true, reden: 'x'.repeat(500) }).reden.length).toBeLessThanOrEqual(200);
    });
});
