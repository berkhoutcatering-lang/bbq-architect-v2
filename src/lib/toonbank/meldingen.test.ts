import { describe, expect, it } from 'vitest';
import { bundelMeldingen, type MeldingRij } from './meldingen';

const regel = (naam: string) => ({ code: 'prijscode_niet_binnen', melding: `Regel 1: pakje 2105100000001 (${naam}) is verkocht, maar was niet binnengemeld.` });
const bon = (id: number, controles: { code: string; melding: string }[], o: Partial<MeldingRij> = {}): MeldingRij =>
    ({ id, soort: 'bon', verwerk_status: 'conflict', fout_code: 'prijscode_niet_binnen', ontvangen_at: `2026-12-0${id}T10:00:00Z`, resultaat: { controles }, ...o });

describe('bundelMeldingen', () => {
    it('maakt één groep van bonnen met alleen pakjes die niet binnengemeld waren', () => {
        const { bundel, los } = bundelMeldingen([bon(3, [regel('Proefworst')]), bon(1, [regel('Proefworst'), regel('Proefham (dik)')]), bon(2, [regel('Proefham (dik)')])]);
        expect(los).toEqual([]);
        expect(bundel).toEqual({ ids: [3, 1, 2], pakjes: 4, van: '2026-12-01T10:00:00Z', tot: '2026-12-03T10:00:00Z', producten: [{ naam: 'Proefham (dik)', keer: 2 }, { naam: 'Proefworst', keer: 2 }] });
    });
    it('laat een bon met nog iets anders apart staan', () => {
        const anders = bon(4, [regel('Proefworst'), { code: 'totaal', melding: 'Totaal klopt niet' }]);
        const fout = bon(5, [regel('Proefworst')], { verwerk_status: 'fout' });
        const zonder = bon(6, []);
        const { bundel, los } = bundelMeldingen([bon(1, [regel('a')]), bon(2, [regel('a')]), bon(3, [regel('a')]), anders, fout, zonder]);
        expect(bundel?.ids).toEqual([1, 2, 3]);
        expect(los.map((j) => j.id)).toEqual([4, 5, 6]);
    });
    it('bundelt twee bonnen nog niet', () => {
        const r = bundelMeldingen([bon(1, [regel('a')]), bon(2, [regel('a')])]);
        expect(r.bundel).toBeNull();
        expect(r.los).toHaveLength(2);
    });
    it('raadt geen naam', () => {
        const vreemd = { code: 'prijscode_niet_binnen', melding: 'andere tekst' };
        expect(bundelMeldingen([1, 2, 3].map((i) => bon(i, [vreemd]))).bundel?.producten).toEqual([{ naam: 'Naam onbekend', keer: 3 }]);
    });
});
