/** Stap K1: wat er nooit in een meetregel blijft staan. Alle codes en adressen hier zijn verzonnen. */
import { describe, expect, it } from 'vitest';
import { meetCode, meetWoord, type Meetregel } from './contractMeten';
import { schoneMeetregel } from './meetSchoon';

const KOP = { meet_id: '5b000001-1a2b-4c3d-8e4f-5a6b7c8d9e0f', moment: '2027-03-06T11:12:02+01:00', app_versie: '0.1.0+test', online: true, bon_id: null };

describe('meetWoord', () => {
    it.each([
        'HB-7K3M-Q9XP', 'HB-CB-1001', 'cb-1001', '7K3M-Q9XP', 'bon 7K3M-Q9XP', 'D-1038-1', 'd1038',
        '1234', '12 34', '12-34', '0612345678', '0031612345678', 'iemand@voorbeeld.test', 'www.voorbeeld.test', 'https://voorbeeld.test/g/81', '  ',
    ])('"%s" gaat niet mee', (woord) => expect(meetWoord(woord)).toBeNull());

    it.each(['7-up', '33cl', '24x33cl', '6x750ml', '24x330ml', '1000gram', 'jonker', 'tripel 8', 'dubbel 8', 'd-dag', 'cbd', 'bokbier 24x33cl'])(
        '"%s" blijft een gewoon woord', (woord) => expect(meetWoord(woord)).toBe(woord));

    it('kleine letters, zonder spaties eromheen, hooguit 80 tekens', () => {
        expect(meetWoord(' Jonker ')).toBe('jonker');
        expect(meetWoord('a'.repeat(100))).toHaveLength(80);
    });
});

describe('meetCode', () => {
    it('houdt een streepjescode, geen telefoonnummer en geen tekst', () => {
        expect(['8712345678906', '20123451', '3161234567890'].map(meetCode)).toEqual(['8712345678906', '20123451', '3161234567890']);
        expect(['0031612345678', '31612345678', 'HB-7K3M-Q9XP', ''].map(meetCode)).toEqual([null, null, null, null]);
    });
});

describe('schoneMeetregel', () => {
    it('maakt de code van een scan en het woord van een zoekactie leeg; de rest blijft', () => {
        const scan: Meetregel = { ...KOP, soort: 'scan', gegevens: { uitslag: 'onbekend', bron: 'zoekveld', code: '0031612345678', lengte: 13, duur_ms: null, langste_pauze_ms: null, verwerk_ms: 40, reden: 'Onbekende code', rest_in_zoekveld: false, artikel_id: null } };
        expect(schoneMeetregel(scan)).toEqual({ ...scan, gegevens: { ...scan.gegevens, code: null } });
        const zoek: Meetregel = { ...KOP, soort: 'zoek', gegevens: { woord: 'HB-7K3M-Q9XP', treffers: 0, uitslag: 'gestopt', artikel_id: null, duur_ms: 900 } };
        expect(schoneMeetregel(zoek)).toEqual({ ...zoek, gegevens: { ...zoek.gegevens, woord: null } });
        const melding: Meetregel = { ...KOP, soort: 'melding', gegevens: { titel: 'Onbekende code', ernst: 'warn' } };
        expect(schoneMeetregel(melding)).toEqual(melding);
    });

    it('ook in wat er vlak voor een open ingave gebeurde', () => {
        const wat = (soort: 'scan' | 'zoek', w: string | null) => ({ soort, seconden_ervoor: 5, uitslag: 'onbekend', wat: w });
        const open: Meetregel = {
            ...KOP, soort: 'open_ingave',
            gegevens: {
                stuk_cents: 450, aantal: 1, duur_ms: null, catalogus_versie: null,
                ervoor: [wat('scan', '8712345678906'), wat('scan', '0031612345678'), wat('scan', 'HB-7K3M-Q9XP'), wat('zoek', 'jonker'), wat('zoek', 'D-1038-1'), wat('zoek', null)],
            },
        };
        const uit = schoneMeetregel(open);
        expect(uit.soort === 'open_ingave' && uit.gegevens.ervoor.map((e) => e.wat)).toEqual(['8712345678906', null, null, 'jonker', null, null]);
    });
});
