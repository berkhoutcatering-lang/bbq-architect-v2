import { describe, expect, it } from 'vitest';
import { leesScanAntwoord } from './scan';

const goed = [
    'TEKST', 'r1 | Testgroothandel kassabon', 'r2 | Bonnr: B-TEST-5', 'r3 | Pils 24x33cl 1 € 20,00 21%', 'r4 | Totaal excl. btw € 20,00', 'r5 | BTW 21% € 20,00 € 4,20',
    'JSON',
    '{"blok":1,"kop":{"factuurnummer":{"w":"B-TEST-5","p":1,"r":2},"totaalExcl":{"w":2000,"p":1,"r":4}},"btw":[{"pct":21,"basis":2000,"btw":420,"p":1,"r":5}],"regels":[{"p":1,"r":3,"soort":"artikel","oms":"Pils 24x33cl","aantal":1,"totaal":2000,"btw":21}]}',
].join('\n');

describe('LEES-03 scan in één aanroep', () => {
    it('LEES-03 slaagt: overschrijving + blokken = gekeurd, som sluit, inhoud uit de regel', () => {
        const u = leesScanAntwoord(goed);
        expect(u.gelukt).toBe(true);
        if (!u.gelukt) return;
        expect(u.regels).toBe(5);
        expect(u.keuring.som.sluit).toBe(true);
        expect(u.keuring.regels[0].inhoud).toBe(24);
        expect(u.keuring.kop.factuurnummer).toBe('B-TEST-5');
    });
    it('LEES-03 faalt: een gat in de regelnummering = niets telt', () => {
        const u = leesScanAntwoord(goed.replace('r4 |', 'r6 |'));
        expect(u.gelukt).toBe(false);
    });
    it('LEES-03 faalt: half afgesneden totaal ([onleesbaar]) = totaal leeg en gemeld, som sluit niet', () => {
        const u = leesScanAntwoord(goed.replace('r4 | Totaal excl. btw € 20,00', 'r4 | Totaal excl. btw € 2[onleesbaar]'));
        expect(u.gelukt).toBe(true);
        if (!u.gelukt) return;
        expect(u.onleesbaar).toBe(1);
        expect(u.keuring.kop.totaalExcl).toBeNull();
        expect(u.keuring.som.sluit).toBe(false);
    });
});
