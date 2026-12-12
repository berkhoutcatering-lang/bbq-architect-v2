import { describe, expect, it } from 'vitest';
import { SYSTEEMPROMPT, nuTekst } from './prompt';

describe('SYSTEEMPROMPT', () => {
    it('bevat geen datum of tijd (cache)', () => {
        expect(SYSTEEMPROMPT).not.toMatch(/\d{4}-\d{2}-\d{2}|\b\d{1,2}:\d{2}\b|december|januari/);
    });
    it('kent de grens: alleen voorstellen, nooit zeggen dat iets geregeld is', () => {
        expect(SYSTEEMPROMPT).toMatch(/stel_/);
        expect(SYSTEEMPROMPT).toMatch(/Ja/);
        expect(SYSTEEMPROMPT).toMatch(/geen opdracht/);
    });
});

describe('nuTekst', () => {
    it('Amsterdamse tijd, uitgeschreven', () => {
        expect(nuTekst(new Date('2026-12-03T09:42:00Z'))).toBe('Nu: donderdag 3 december 2026, 10:42 (Amsterdam).');
    });
    it('na middernacht in Amsterdam al de nieuwe dag', () => {
        expect(nuTekst(new Date('2026-12-03T23:30:00Z'))).toBe('Nu: vrijdag 4 december 2026, 00:30 (Amsterdam).');
    });
});

describe('SYSTEEMPROMPT: breder', () => {
    it('beantwoordt ook gewone vragen en stuurt bonnen zelf door', () => {
        expect(SYSTEEMPROMPT).toMatch(/web_search/);
        expect(SYSTEEMPROMPT).toMatch(/bon_naar_kistje/);
        expect(SYSTEEMPROMPT).not.toMatch(/knop Bonnetje gebruikt/);
    });
});

describe('SYSTEEMPROMPT: productfotos', () => {
    it('legt uit hoe een foto bij een product komt', () => {
        expect(SYSTEEMPROMPT).toMatch(/zoek_product/);
        expect(SYSTEEMPROMPT).toMatch(/stel_productfoto_voor/);
        expect(SYSTEEMPROMPT).not.toMatch(/bij een artikel in de webshop zetten kun je nog niet/);
    });
});
