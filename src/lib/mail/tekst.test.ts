import { describe, expect, it } from 'vitest';
import { antwoordOnderwerp, heeftOpenPlek, zonderCitaat } from './tekst';

describe('zonderCitaat', () => {
    it('knipt het geciteerde bericht eraf', () => {
        expect(zonderCitaat('Hoi Jan,\n\nDat kan.\n\nOp ma 7 dec 2026 om 09:00 schreef Jan <jan@x.nl>:\n> Kan het?\n> Groet')).toBe('Hoi Jan,\n\nDat kan.');
    });
    it('knipt ook Engelse en Outlook-citaten', () => {
        expect(zonderCitaat('Prima.\n\nOn Mon, Dec 7, 2026 at 9:00 AM Jan <jan@x.nl> wrote:\n> x')).toBe('Prima.');
        expect(zonderCitaat('Prima.\n\n-----Oorspronkelijk bericht-----\nVan: Jan')).toBe('Prima.');
        expect(zonderCitaat('Prima.\n\nVan: Jan <jan@x.nl>\nVerzonden: maandag\nAan: info')).toBe('Prima.');
    });
    it('laat tekst zonder citaat heel', () => {
        expect(zonderCitaat('Hoi,\n\nTot zaterdag!')).toBe('Hoi,\n\nTot zaterdag!');
    });
    it('haalt losse geciteerde regels weg', () => {
        expect(zonderCitaat('Ja hoor.\n> oude regel\nGroet')).toBe('Ja hoor.\nGroet');
    });
});

describe('antwoordOnderwerp', () => {
    it('zet Re: ervoor, één keer', () => {
        expect(antwoordOnderwerp('Bruiloft 14 juni')).toBe('Re: Bruiloft 14 juni');
        expect(antwoordOnderwerp('RE: Bruiloft')).toBe('RE: Bruiloft');
        expect(antwoordOnderwerp('Antw: Bruiloft')).toBe('Antw: Bruiloft');
        expect(antwoordOnderwerp('')).toBe('Re: (geen onderwerp)');
    });
});

describe('heeftOpenPlek', () => {
    it('ziet een plek die de AI openliet', () => {
        expect(heeftOpenPlek('Voor 40 gasten kom je uit op [in te vullen: prijs per persoon].')).toBe(true);
        expect(heeftOpenPlek('[ In te vullen ]')).toBe(true);
        expect(heeftOpenPlek('Dat is op [nog in te vullen: datum].')).toBe(true);
        expect(heeftOpenPlek('[INVULLEN: prijs]')).toBe(true);
    });
    it('gewone tekst en gewone haken zijn geen open plek', () => {
        expect(heeftOpenPlek('Het formulier is makkelijk in te vullen.')).toBe(false);
        expect(heeftOpenPlek('Zie de offerte [bijlage 1].')).toBe(false);
        expect(heeftOpenPlek('')).toBe(false);
    });
});
