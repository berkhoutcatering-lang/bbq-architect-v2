/** Nooit geteld: in één keer invullen wat er nodig is, zonder dat de app zelf iets op de lijst zet. */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { KeukenZonderAantal } from '@/lib/dal/bestelvoorstel';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => {} }) }));
vi.mock('../actions', () => ({ zetEigenAantallenAction: async () => ({ ok: true }) }));
const { default: ZonderAantal, overalIngevuld } = await import('./ZonderAantal');

const regel = (inventory_id: number, hooguit_nodig: number) => ({ inventory_id, naam: `Proef ${inventory_id}`, unit: 'kg', hooguit_nodig, uitleg: 'Nooit geteld.', leverancier_id: null }) as KeukenZonderAantal;

describe('Hier staat geen aantal bij', () => {
    it('vult de lege vakken met een komma, en laat staan wat hij zelf al invulde', () => {
        expect(overalIngevuld([regel(1, 8.8), regel(2, 4), regel(3, 2)], { 2: '1,5', 3: ' ' })).toEqual({ 1: '8,8', 2: '1,5', 3: '2' });
    });
    it('begint leeg, met één knop voor alles en de uitleg dat het hele aantal er staat', () => {
        const s = renderToStaticMarkup(createElement(ZonderAantal, { regels: [regel(1, 8.8), regel(2, 4)], leveranciers: [], vakje: null }));
        expect(s).toContain('Vul overal in wat nodig is');
        expect(s).toContain('Zet alles wat ingevuld is op de lijst');
        expect(s).toContain('Wat er nog ligt, is daar niet af');
        expect(s).not.toContain('value="8,8"');
    });
});
