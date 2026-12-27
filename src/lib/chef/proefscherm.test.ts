import { describe, expect, it } from 'vitest';
import type { ChefData } from './laden';
import { proefVoorScherm } from './proefscherm';
import type { Proef } from './types';

/* Fictief. */
const proef = (status: Proef['status']) => ({ id: 'x', product_id: 'p', status, is_fictief: true, gestart_at: '2027-01-04T08:00:00Z' }) as Proef;
const data = {
    ontbreekt: false, producten: [{ id: 'p', naam: 'Test' }], versies: [{ id: 'v', product_id: 'p', nummer: 1, status: 'vastgelegd' }], regels: [], controles: [], afstamming: [], standen: [], metingen: [], proeven: [], besluiten: [],
    runs: [{ id: 'run-vers', versie_id: 'v', is_fictief: true, nummer: 'OEFEN-1', dag: '2027-01-04', status: 'klaar' }, { id: 'run-oud', versie_id: 'v', is_fictief: true, nummer: 'OEFEN-2', dag: '2027-01-02', status: 'klaar' }],
    porties: [{ id: 'a', run_id: 'run-vers', proef_id: 'x', code: '417' }, { id: 'b', run_id: 'run-oud', proef_id: 'x', code: '862' }],
    varianten: [{ id: 'A', proef_id: 'x', letter: 'A', naam: 'vers' }, { id: 'B', proef_id: 'x', letter: 'B', naam: 'bewaard' }],
    voorspellingen: [], afwijkingen: [], geproefd: { x: ['Eik'] },
    beoordelingen: [{ proef_id: 'x', portie_id: 'a', proever: 'Eik', score: 5, tweede_hap: null }, { proef_id: 'x', portie_id: 'b', proever: 'Eik', score: 2, tweede_hap: null }],
} as unknown as ChefData;
const sleutel = [{ portie_id: 'a', code: '417', variant_id: 'A', letter: 'A' }, { portie_id: 'b', code: '862', variant_id: 'B', letter: 'B' }];

describe('wat er tijdens het proeven naar het toestel gaat', () => {
    it('geen sleutel, geen scores, geen partij en geen codes, ook niet als ze per ongeluk meekomen', () => {
        const s = proefVoorScherm(data, proef('bezig'), sleutel);
        const tekst = JSON.stringify(s);
        for (const verboden of ['417', '862', 'run-vers', 'run-oud', 'OEFEN', '"score"', 'variant_id']) expect(tekst).not.toContain(verboden);
        expect(s.uitslag).toBeNull();
        expect(s.geproefd).toEqual(['Eik']);
    });
    it('na het onthullen is alles te zien', () => {
        const s = proefVoorScherm(data, proef('onthuld'), sleutel);
        expect(s.sleutel).toHaveLength(2);
        expect(s.uitslag?.winnaar?.letter).toBe('A');
    });
    it('mogelijk onveilig komt altijd mee', () => {
        const d = { ...data, afwijkingen: [{ run_id: 'run-oud', veiligheid: true, afgesloten_at: null, wat: 'rare geur' }] } as unknown as ChefData;
        expect(proefVoorScherm(d, proef('bezig'), []).onveilig).toBe('rare geur');
    });
});
