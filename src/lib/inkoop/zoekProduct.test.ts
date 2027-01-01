import { describe, expect, it } from 'vitest';
import { zoekProducten } from './zoekProduct';

const p = ['Rookworst', 'Proefbier blond', 'Appeltaart', 'Blond proefbier', 'Crème'].map((naam) => ({ naam }));
const namen = (tekst: string, max?: number) => zoekProducten(p, tekst, max).rijen.map((x) => x.naam);

describe('product zoeken', () => {
    it('staat op alfabet zonder zoekwoord', () => expect(namen('')).toEqual(['Appeltaart', 'Blond proefbier', 'Crème', 'Proefbier blond', 'Rookworst']));
    it('zoekt elk woord los, en zet wat ermee begint bovenaan', () => {
        expect(namen('proef')).toEqual(['Proefbier blond', 'Blond proefbier']);
        expect(namen('blond bier')).toEqual(['Blond proefbier', 'Proefbier blond']);
        expect(namen('creme')).toEqual(['Crème']);
        expect(namen('bestaat niet')).toEqual([]);
    });
    it('zegt hoeveel er nog zijn', () => expect(zoekProducten(p, '', 2)).toMatchObject({ meer: 3 }));
});
