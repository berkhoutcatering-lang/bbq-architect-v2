import { describe, expect, it } from 'vitest';
import { nieuw, type Pakket } from './pakket';
import { schap } from './schap';

const p: Pakket = {
    ...nieuw('2026-12-31'),
    regels: [
        { id:'a', eenheid:'gram', per:'150', apart:'100' },
        { id:'b', eenheid:'stuk', per:'2', apart:'1' },
    ],
};
const a = { id:'a', naam:'Oude kaas', eenheid:'gram' as const, vrij:800, prijsPer:100, winkelCent:275 };
const b = { id:'b', naam:'Broodje', eenheid:'stuk' as const, vrij:20, prijsPer:1, winkelCent:85 };

describe('losse schapprijzen van één pakket', () => {
    it('rekent met de prijs per eenheid en telt winkelbuffers en pakketprijs niet mee', () => {
        expect(schap({ ...p, prijs:'9,99', keuken:'30' }, [b,a])).toBe(413 + 170);
        expect(schap(p, [a, { ...b, prijsPer:4 }])).toBe(413 + 43);
    });
    it('weigert een deelbedrag bij een ontbrekende, onbekende of foutieve prijs', () => {
        expect(schap(p, [a])).toBeNull();
        for (const n of [undefined, null, 0, -1, NaN, Infinity, 1.2, Number.MAX_SAFE_INTEGER+1]) {
            expect(schap(p, [a, { ...b, prijsPer:n }])).toBeNull();
            expect(schap(p, [a, { ...b, winkelCent:n }])).toBeNull();
        }
        expect(schap(p, [a, { ...b, prijsPer:Number.MAX_SAFE_INTEGER, winkelCent:Number.MAX_SAFE_INTEGER }])).toBeNull();
    });
    it('weigert dubbele ids, verkeerde eenheden en lege of ongeldige regels', () => {
        expect(schap(p, [a,b,a])).toBeNull();
        expect(schap(p, [a,{ ...b, eenheid:'gram' }])).toBeNull();
        expect(schap({ ...p, regels:[] }, [a,b])).toBeNull();
        expect(schap({ ...p, regels:[...p.regels,p.regels[0]] }, [a,b])).toBeNull();
        for (const per of ['', '0', '-1', '1.2', '1e3', '10000000'])
            expect(schap({ ...p, regels:[{ ...p.regels[0], per }] }, [a])).toBeNull();
    });
    it('bewaakt de uiterste invulbare pakketprijs in centen', () => {
        expect(schap(p, [a,{ ...b, winkelCent:499793 }])).toBe(999999);
        expect(schap(p, [a,{ ...b, winkelCent:499794 }])).toBeNull();
    });
});
