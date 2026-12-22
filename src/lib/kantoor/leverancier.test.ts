/** Nummers van een leverancier nakijken. Alle nummers verzonnen (de repo is openbaar). */
import { describe, expect, it } from 'vitest';
import { keurNummers } from './leverancier';

const leeg = { kvk: null, btw: null, iban: null };
const eigen = { kvk: '11111111', btw: 'NL000000001B01', iban: 'NL91 ABNA 0417 1643 00' };
const GB = 'GB82 WEST 1234 5698 7654 32';
const keur = (n: Partial<typeof leeg> | Record<string, string>, anderen: Parameters<typeof keurNummers>[1] = []) => keurNummers({ ...leeg, ...n }, anderen, [eigen]);

describe('keurNummers', () => {
    it('goede nummers mogen, met spaties, kleine letters en punten zoals gedrukt', () => {
        expect(keur({ kvk: '1234 5678', btw: 'nl 9999.99.999 b01', iban: GB })).toEqual({});
        expect(keur({ btw: '999999999B01' })).toEqual({});
        expect(keur({ btw: 'DE 123456789' })).toEqual({});
        expect(keur({ iban: GB.toLowerCase() })).toEqual({});
        expect(keur({ btw: 'CHE-123.456.789 MWST' })).toEqual({});
        expect(keur({ btw: 'RO 1234' })).toEqual({});
        expect(keur({ btw: 'BE 0123.456.789' })).toEqual({});
    });
    it('alles leeg mag: zo haal je een nummer weer weg', () => { expect(keur({})).toEqual({}); expect(keur({ kvk: '  ' })).toEqual({}); });
    it.each([['1234567'], ['123456789'], ['1234567A']])('KvK %s klopt niet', (kvk) => { expect(keur({ kvk })).toEqual({ kvk: 'Een KvK-nummer heeft 8 cijfers.' }); });
    it.each([['NL99999999B01'], ['999999999B1'], ['NL999999999'], ['123456789'], ['abc'], ['XX12345']])('btw %s klopt niet', (btw) => { expect(keur({ btw })).toHaveProperty('btw'); });
    it.each([['GB82WEST12345698765433'], ['GB82'], ['1234567890']])('IBAN %s klopt niet', (iban) => { expect(keur({ iban })).toEqual({ iban: 'Dit rekeningnummer klopt niet. Kijk het nog eens na op de factuur.' }); });
    it('een Nederlandse IBAN heeft 18 tekens, ook als het controlegetal toevallig klopt', () => { expect(keur({ iban: 'NL06ABNA04171643001' })).toHaveProperty('iban'); });
    it('onze eigen nummers horen nooit bij een leverancier', () => {
        expect(keur({ kvk: '1111 1111' }).kvk).toBe('Dit is ons eigen nummer. Vul het nummer van de leverancier in.');
        expect(keur({ btw: '000000001 b01' })).toHaveProperty('btw');
        expect(keur({ iban: 'nl91abna0417164300' })).toHaveProperty('iban');
    });
    it('een Duitse IBAN heeft 22 tekens, ook als het controlegetal toevallig klopt', () => { expect(keur({ iban: 'DE5137040044053201300' })).toHaveProperty('iban'); });
    it('een nummer dat al bij een ander staat wordt geweigerd, met de naam erbij', () => {
        const ander = [{ id: '2', naam: 'Testgroothandel', kvk: '12345678', btw: 'NL999999999B01', iban: GB }];
        expect(keur({ kvk: '1234 5678', btw: '999999999b01', iban: GB }, ander)).toEqual({
            kvk: 'Dit nummer staat al bij Testgroothandel.', btw: 'Dit nummer staat al bij Testgroothandel.', iban: 'Dit nummer staat al bij Testgroothandel.' });
    });
});
