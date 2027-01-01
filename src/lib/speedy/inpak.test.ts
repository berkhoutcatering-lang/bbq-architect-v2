import { describe, expect, it } from 'vitest';
import { telInpak } from './inpak';

describe('Inpakcontrole met de bewaarde telling', () => {
    it('telt alleen fysiek gelabelde bakjes, ook als je opnieuw controleert', () => {
        for (let i = 0; i < 2; i++) expect(telInpak(32, 1, '', '26', '6')).toEqual({ verschil: 0 });
        expect(telInpak(32, 1, '', '27', '6').verschil).toBe(-1);
        expect(telInpak(32, 1, '', '24', '6').verschil).toBe(2);
    });
    it('vraagt bij meerdere stuks per bakje altijd wat Gemaakt telt', () => {
        expect(telInpak(9, 4, '', '2', '1').verschil).toBeUndefined();
        expect(telInpak(9, 4, 'stuks', '2', '1').verschil).toBe(0);
        expect(telInpak(9, 4, 'bakjes', '2', '1').verschil).toBe(6);
        expect(telInpak(9, 4, 'bakjes', '8', '1').verschil).toBe(0);
        expect(telInpak(9, 4, 'stuks', '2', '0').verschil).toBe(1);
    });
    it('laat een ontbrekende of onbruikbare waarde open', () => {
        for (const n of ['', ' ', '-1', '+1', '1.0', '1e3', '0,5', 'Infinity', '9007199254740992']) {
            expect(telInpak(1, 1, '', n, '0').verschil).toBeUndefined();
            expect(telInpak(1, 1, '', '1', n).verschil).toBeUndefined();
        }
        for (const n of [undefined, 0, 0.1, -3, NaN]) expect(telInpak(1, n, 'stuks', '1', '0').verschil).toBeUndefined();
        expect(telInpak(0, 1, '', '0', '0').verschil).toBeUndefined();
    });
});
