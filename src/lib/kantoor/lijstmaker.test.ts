import { describe, expect, it } from 'vitest';
import { gevolgVan, lijstMelding, maakLijst, zin, type WachtendeKetting } from './lijstmaker';

const k = (id: string, p: Partial<WachtendeKetting> = {}): WachtendeKetting => ({
    id, soort: 'drank', titel: null, modus: 'echt', akkoord_niveau: 1, plan: {}, created_at: `2026-12-${10 + Number(id.replace(/\D/g, '') || 0)}T05:00:00Z`, ...p,
});

describe('Lijstmaker', () => {
    it('hooguit drie keuzes, de rest schuift door', () => {
        const l = maakLijst([k('k1'), k('k2'), k('k3'), k('k4'), k('k5')]);
        expect(l.keuzes.map((x) => x.keten_id)).toEqual(['k1', 'k2', 'k3']);
        expect(l.keuzes.map((x) => x.positie)).toEqual([1, 2, 3]);
        expect(l.doorgeschoven).toEqual(['k4', 'k5']);
    });
    it('schaduw telt niet mee', () => {
        const l = maakLijst([k('k1', { modus: 'schaduw' }), k('k2')]);
        expect(l.keuzes.map((x) => x.keten_id)).toEqual(['k2']);
        expect(l.schaduw.map((x) => x.id)).toEqual(['k1']);
    });
    it('volgorde: rood, niveau 2, drank, twijfel, rest; daarbinnen oudste eerst', () => {
        const l = maakLijst([
            k('k1', { soort: 'dagpitch' }),
            k('k2', { soort: 'twijfel' }),
            k('k3'),
            k('k4', { soort: 'bestelcheck', akkoord_niveau: 2 }),
            k('k5', { soort: 'onderhoud', plan: { rood: true } }),
            k('k0'),
        ]);
        expect(l.keuzes.map((x) => x.keten_id)).toEqual(['k5', 'k4', 'k0']);
        expect(l.doorgeschoven).toEqual(['k3', 'k2', 'k1']);
    });
    it('zinnen uit sjablonen', () => {
        expect(zin(k('k1', { plan: { leverancier: 'Elings', nieuw: 12, bekend: 2, let_op: 1 } })).vraag).toBe('Levering Elings: 12 nieuw, 2 bekend, 1 let op.');
        const t = zin(k('k2', { soort: 'twijfel', plan: { van_naam: 'Hanos', onderwerp: 'Factuur 88', voorstel: 'inkoopbon', voorstel_naam: 'Inkoopbon' } }));
        expect(t.vraag).toBe('Onbekende mail van Hanos: "Factuur 88". Voorstel: Inkoopbon.');
        expect(t.opties.map((o) => o.letter)).toEqual(['A', 'B', 'C']);
    });
    it('melding alleen als er iets te kiezen is', () => {
        expect(lijstMelding(maakLijst([]))).toBeNull();
        expect(lijstMelding(maakLijst([k('k1', { plan: { leverancier: 'Elings', nieuw: 1, bekend: 0 } }), k('k2'), k('k3'), k('k4')]))).toEqual({
            title: 'Vandaag 3 keuzes voor jou',
            body: 'Levering Elings: 1 nieuw, 0 bekend. +2 (1 schuift door naar morgen)',
        });
    });
    it('gevolgen van A, B en C', () => {
        expect(gevolgVan(k('k1'), 'A')).toEqual({ ketting: 'klaar' });
        expect(gevolgVan(k('k1'), 'B')).toEqual({ ketting: 'blijft' });
        expect(gevolgVan(k('k1'), 'C')).toEqual({ ketting: 'blijft' });
        const t = k('k2', { soort: 'twijfel', plan: { voorstel: 'inkoopbon' } });
        expect(gevolgVan(t, 'A')).toEqual({ ketting: 'klaar', afzender: { ketting: 'inkoopbon' } });
        expect(gevolgVan(t, 'B')).toEqual({ ketting: 'afgewezen', afzender: { ketting: 'negeren' } });
        const g = k('k3', { soort: 'twijfel', plan: { voorstel: 'geen' } });
        expect(gevolgVan(g, 'A')).toEqual({ ketting: 'klaar', afzender: { ketting: 'negeren' } });
        expect(gevolgVan(g, 'B')).toEqual({ ketting: 'klaar' });
    });
});
