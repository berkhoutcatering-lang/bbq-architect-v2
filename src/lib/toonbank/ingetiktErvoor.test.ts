import { describe, expect, it } from 'vitest';
import { telErvoor } from './ingetiktErvoor';

let n = 0;
const regel = (soort: string, gegevens: object, extra: object = {}) => ({
    meet_id: `5b000000-0000-4000-8000-${String(++n).padStart(12, '0')}`, moment: '2027-01-04T10:00:00+00:00', app_versie: '0.1.0+test', online: true, bon_id: null, soort, gegevens, ...extra,
});
const scan = (uitslag: string, code: string | null = '5410702001234') => regel('scan', { uitslag, bron: 'scanner', code, lengte: 13, duur_ms: 60, langste_pauze_ms: 8, verwerk_ms: 100, reden: null, rest_in_zoekveld: false, artikel_id: null });
const open = (ervoor: [string, string][], online = true) => regel('open_ingave', { stuk_cents: 450, aantal: 1, duur_ms: 3000, catalogus_versie: 1, ervoor: ervoor.map(([soort, uitslag]) => ({ soort, uitslag, seconden_ervoor: 5, wat: null })) }, { online });

describe('wat er vlak voor een open ingave gebeurde', () => {
    it('elke open ingave telt in precies een groep', () => {
        const c = telErvoor([
            open([['scan', 'onbekend'], ['zoek', 'geen_treffer']]), open([['scan', 'afgebroken']]),
            open([['scan', 'op_bon'], ['zoek', 'geen_treffer']]), open([['zoek', 'niet_gekozen']]),
            open([['verbinding', 'weg']]), open([], false), open([]), open([['scan', 'op_bon']]),
        ]);
        expect(Object.fromEntries(c.groepen.map((g) => [g.groep, g.keer]))).toEqual({ scan: 2, zoek_leeg: 1, zoek_wel: 1, verbinding: 2, niets: 2 });
        expect(c.groepen.reduce((s, g) => s + g.keer, 0)).toBe(c.open_ingaves);
    });

    it('telt onbekende codes, zoekwoorden zonder treffer en stille scans', () => {
        const zoek = (woord: string | null, treffers: number) => regel('zoek', { woord, treffers, uitslag: 'gestopt', artikel_id: null, duur_ms: 900 });
        const c = telErvoor([scan('onbekend'), scan('onbekend'), scan('onbekend', '8712345678906'), scan('onbekend', null), scan('niets'), scan('afgebroken'), scan('op_bon'), zoek('jonker', 0), zoek('jonker', 0), zoek('rub', 4), zoek(null, 0)]);
        expect(c.codes.map((x) => [x.wat, x.keer])).toEqual([['5410702001234', 2], ['8712345678906', 1]]);
        expect(c.woorden.map((x) => [x.wat, x.keer])).toEqual([['jonker', 2]]);
        expect([c.stille_scans, c.scans]).toEqual([2, 7]);
    });

    it('een regel die niet past, telt niet mee en breekt niets', () => {
        expect(telErvoor([{ soort: 'iets nieuws' }, null, scan('op_bon')]).scans).toBe(1);
        expect(telErvoor([])).toMatchObject({ open_ingaves: 0, codes: [], woorden: [] });
    });
});
