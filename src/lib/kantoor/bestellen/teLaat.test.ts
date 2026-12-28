import { describe, expect, it } from 'vitest';
import { isTeLaat, oudeBestellingZin, type OudeBestelling } from './teLaat';

const order = (over: Partial<OudeBestelling> = {}): OudeBestelling => ({
    leverancier_naam: 'Verzonnen Groothandel', sent_at: '2026-07-30T09:00:00Z', window_end: '2026-08-13',
    lines: [{ inventory_id: 1, naam: 'Proefbrisket', qty_ordered: 10, qty_received: null, unit: 'kg' }, { inventory_id: 2, naam: 'Proefzout', qty_ordered: 4, qty_received: null, unit: 'kg' }], ...over,
});
const VANDAAG = '2026-12-27';

describe('een oude bestelling waardoor er minder op de lijst staat', () => {
    it('noemt de leverancier, de dag en alleen de producten waar het om gaat', () => {
        const zin = oudeBestellingZin([order()], [1], VANDAAG)!;
        expect(zin).toContain('Verzonnen Groothandel van 30 juli (10 kg Proefbrisket)');
        expect(zin).not.toContain('Proefzout');
    });
    it('van een deel dat al binnen is, telt alleen de rest; is alles binnen, dan niets', () => {
        const met = (qty_received: number) => oudeBestellingZin([order({ lines: [{ ...order().lines[0], qty_received }] })], [1], VANDAAG);
        expect(met(7.5)).toContain('2,5 kg Proefbrisket');
        expect(met(10)).toBeNull();
    });
    it('niets te melden: nog op tijd, of het scheelt niets op de lijst', () => {
        expect(oudeBestellingZin([order({ window_end: VANDAAG })], [1], VANDAAG)).toBeNull();
        expect(oudeBestellingZin([order({ window_end: null })], [1], VANDAAG)).toBeNull();
        expect(oudeBestellingZin([order()], [], VANDAAG)).toBeNull();
        expect(isTeLaat('2026-12-26', VANDAAG)).toBe(true);
    });
    it('meer dan één: het aantal, met wie en wanneer', () => {
        expect(oudeBestellingZin([order(), order({ leverancier_naam: 'Proefslager', sent_at: null })], [1], VANDAAG)).toContain('door 2 oude bestellingen (Verzonnen Groothandel van 30 juli, Proefslager)');
    });
});
