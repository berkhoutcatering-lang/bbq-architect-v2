import { describe, expect, it } from 'vitest';
import { StandSchema, isSchermSleutel, nieuweSchermSleutel, schermKanaal } from './scherm';

describe('schermsleutel', () => {
    it('vorm: sch_ + 32 tekens base32', () => {
        expect(isSchermSleutel('sch_' + 'a'.repeat(32))).toBe(true);
        expect(isSchermSleutel('sch_' + 'a'.repeat(31))).toBe(false);
        expect(isSchermSleutel('sch_' + 'A'.repeat(32))).toBe(false);
        expect(isSchermSleutel('tb_' + 'a'.repeat(32))).toBe(false);
        expect(isSchermSleutel(null)).toBe(false);
    });
    it('vaste bytes geven een vaste sleutel', () => {
        const nullen = () => new Uint8Array(32);
        expect(nieuweSchermSleutel(nullen)).toBe('sch_' + 'a'.repeat(32));
        const oplopend = (n: number) => Uint8Array.from({ length: n }, (_, i) => i);
        expect(nieuweSchermSleutel(oplopend)).toBe('sch_abcdefghijklmnopqrstuvwxyz234567');
    });
    it('kanaalnaam', () => {
        expect(schermKanaal('abc')).toBe('scherm-abc');
    });
});

describe('StandSchema', () => {
    it('recept heeft id en bron nodig', () => {
        expect(StandSchema.safeParse({ weergave: 'recept', verwijzing: {} }).success).toBe(false);
        expect(StandSchema.safeParse({ weergave: 'recept', verwijzing: { id: '6', bron: 'recept' } }).success).toBe(true);
    });
    it('vandaag zonder verwijzing', () => {
        expect(StandSchema.parse({ weergave: 'vandaag' })).toEqual({ weergave: 'vandaag', verwijzing: {} });
    });
});
