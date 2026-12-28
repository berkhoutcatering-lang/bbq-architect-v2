import { describe, expect, it } from 'vitest';
import { bonUitLink, verseBon } from './bonLade';

describe('de lade in het Bonnenkistje', () => {
    it('een link met een gek of te groot nummer opent niets, in plaats van de pagina te laten omvallen', () => {
        expect(bonUitLink('12')).toBe(12);
        for (const v of ['100000000000000000000', '9007199254740992', '1e400', '-3', '0', '1.5', 'abc', '', undefined, ['12'], ['1', '2']]) expect(bonUitLink(v), String(v)).toBeNull();
    });
    it('toont wat de server nu geeft, niet de kopie van toen hij tikte', () => {
        const oud = { id: 1, telt: true }, vers = { id: 1, telt: false }, ander = { id: 2, telt: true };
        expect(verseBon(oud, [ander, vers], null)).toBe(vers);
        /* Uit een link: die staat niet altijd in de lijst, en een zoeklijst weet minder van hem. */
        expect(verseBon(oud, [ander], vers)).toBe(vers);
        expect(verseBon(oud, [{ id: 1, telt: true }], vers)).toBe(vers);
        expect(verseBon(oud, [ander], ander)).toBe(oud);
        expect(verseBon(null, [vers], vers)).toBeNull();
    });
});
