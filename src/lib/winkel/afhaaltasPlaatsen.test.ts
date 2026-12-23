/**
 * De afhaaltas als order opslaan: een regel zonder prijs moet in de database
 * als "prijs volgt" staan, anders kan Mathijs de prijs niet invullen.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('./momentVoor', () => ({ momentVoor: async () => 'm-1' }));
vi.mock('./plaatsing', () => ({ plaatsBestelling: async () => ({ status: 'geplaatst' }) }));

import { plaatsAfhaaltas } from './afhaaltasPlaatsen';
import { naamMetPrijs } from './handmatig';
import type { Artikel } from './rekenen';
import type { NieuweOrder, Tenant, WinkelStore } from './store';

const artikel = (id: string, slug: string, naam: string, prijs_cents: number | null, publiek = true): Artikel => ({
    id, slug, naam, eenheid: 'per stuk', telt: 'stuks', prijs_cents, btw_pct: 9, minimum: 1, maximum: null,
    verzendbaar: false, gekoeld: false, moment_soort: 'geen', moment_groep: null, afhaalmoment_tekst: null,
    capaciteit_soort: 'regel', doos_klein_max: null, doos_groot: null, voorraad: null, actief: true, publiek,
});

function opzet(regelFout: { message: string } | null = null) {
    const updates: { tabel: string; rij: Record<string, unknown>; id: unknown }[] = [];
    const orders: NieuweOrder[] = [];
    const sb = { from: (tabel: string) => ({ update: (rij: Record<string, unknown>) => ({ eq: async (_k: string, id: unknown) => { updates.push({ tabel, rij, id }); return { error: tabel === 'winkel_order_regels' ? regelFout : null }; } }) }) };
    const order = { id: 5, nummer: 'W-1', token: 't', status: 'wacht' };
    const store = {
        vindOrderOpSleutel: async () => null,
        laadBronnen: async () => ({ artikelen: [artikel('a-worst', 'worst', 'Worst', 300), artikel('a-opmaat', 'op-maat', 'Op maat', null, false)], producten: [], slots: [] }),
        plaatsOrder: async (o: NieuweOrder) => { orders.push(o); return { ok: true, waarde: order }; },
        laadRegels: async () => [{ id: 101 }, { id: 102 }],
        bevestigBetaling: async () => 'betaald',
        vindOrderOpToken: async () => ({ ...order, status: 'betaald' }),
    } as unknown as WinkelStore;
    return { sb: sb as never, store, updates, orders };
}
const lead = { id: 9, naam: 'Jan', email: 'jan@example.test', telefoon: null };
const tenant = { orgId: 'org-1' } as unknown as Tenant;
const tas = (...slugs: string[]) => ({ regels: slugs.map((slug) => ({ slug, aantal: 2, datum: '2026-12-09' })), ophaler: '', opmerking: '', totaalCenten: 1790 });

describe('plaatsAfhaaltas', () => {
    it('zet alleen de regel zonder prijs op "prijs volgt" en geeft terug wat er na te kijken is', async () => {
        const h = opzet();
        const uit = await plaatsAfhaaltas(h.sb, h.store, tenant, lead, tas('worst', 'marmelade-ui'));
        expect(uit).toMatchObject({ ok: true, nummer: 'W-1', nakijken: [expect.stringContaining('Marmelade ui')] });
        expect(h.orders[0]).toMatchObject({ totaalCenten: 600, restCenten: 600 });
        expect(h.orders[0]!.regels).toHaveLength(2);
        expect(h.updates.filter((u) => u.tabel === 'winkel_order_regels')).toEqual([
            { tabel: 'winkel_order_regels', id: 102, rij: { prijs_volgt: true, toelichting: expect.stringContaining('marmelade-ui') } },
        ]);
    });

    it('"prijs volgt" opslaan mislukt: dat komt op de lijst om na te kijken', async () => {
        const h = opzet({ message: 'weg' });
        const uit = await plaatsAfhaaltas(h.sb, h.store, tenant, lead, tas('worst', 'marmelade-ui'));
        expect(uit.ok && uit.nakijken.join(' ')).toContain('opnieuw in');
    });

    it('een gewone tas: geen regel aangepast, niets na te kijken', async () => {
        const h = opzet();
        expect(await plaatsAfhaaltas(h.sb, h.store, tenant, lead, tas('worst'))).toMatchObject({ ok: true, nakijken: [] });
        expect(h.updates.filter((u) => u.tabel === 'winkel_order_regels')).toEqual([]);
    });
});

describe('naamMetPrijs', () => {
    it('haalt "(prijs volgt)" van de naam zodra de prijs er is, en laat andere namen met rust', () => {
        expect(naamMetPrijs('Marmelade ui (prijs volgt)')).toBe('Marmelade ui');
        expect(naamMetPrijs('Rollade')).toBe('Rollade');
    });
});
