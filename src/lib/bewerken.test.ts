import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { BOTSING_ZIN, gelijk, gewijzigdeVelden, veiligBijwerken } from './bewerken';

function db(rij: Record<string, unknown> | null) {
    const update = vi.fn();
    const sb = { from: () => ({
        select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: rij, error: null }) }) }),
        update: (v: Record<string, unknown>) => { update(v); return { eq: () => ({ select: () => ({ single: async () => ({ data: { ...rij, ...v }, error: null }) }) }) }; },
    }) } as unknown as SupabaseClient;
    return { sb, update };
}
const open = { id: 1, status: 'verzonden', client_naam: 'Proefklant', client_adres: null, items: [{ desc: 'Proef', qty: 1 }] };

describe('veilig bijwerken', () => {
    it('zet een intussen betaalde factuur niet terug als je alleen kijkt en opslaat', async () => {
        const { sb, update } = db({ ...open, status: 'betaald' });
        expect((await veiligBijwerken(sb, 'facturen', 1, { status: 'verzonden', client_naam: 'Proefklant', client_adres: '' }, open)).ok).toBe(true);
        expect(update).not.toHaveBeenCalled();
    });
    it('schrijft alleen het veld dat je veranderde', async () => {
        const { sb, update } = db({ ...open, status: 'betaald' });
        await veiligBijwerken(sb, 'facturen', 1, { status: 'verzonden', client_naam: 'Andere naam' }, open);
        expect(update).toHaveBeenCalledWith({ client_naam: 'Andere naam' });
    });
    it('slaat niets op als hetzelfde veld intussen anders is', async () => {
        const { sb, update } = db({ ...open, client_naam: 'Derde naam' });
        expect(await veiligBijwerken(sb, 'facturen', 1, { client_naam: 'Andere naam' }, open)).toEqual({ ok: false, error: BOTSING_ZIN });
        expect(update).not.toHaveBeenCalled();
    });
    it('bewaakt een veld: regels wijzigen kan niet als de status intussen veranderde', async () => {
        const { sb, update } = db({ ...open, status: 'betaald' });
        expect((await veiligBijwerken(sb, 'facturen', 1, { items: [] }, open, ['status'])).ok).toBe(false);
        expect(update).not.toHaveBeenCalled();
    });
    it('meldt een rij die er niet meer is', async () => expect((await veiligBijwerken(db(null).sb, 'facturen', 1, { client_naam: 'x' }, open)).ok).toBe(false));
    it('ziet leeg als leeg en "12" als 12, en let niet op de volgorde van velden', () => {
        expect(gelijk(null, '')).toBe(true);
        expect(gelijk([], undefined)).toBe(true);
        expect(gelijk('12', 12)).toBe(true);
        expect(gelijk(0, null)).toBe(false);
        expect(gelijk({ a: 1, b: 2 }, { b: 2, a: 1 })).toBe(true);
        expect(gewijzigdeVelden({ a: '', b: 2 }, { a: null, b: 1 })).toEqual(['b']);
    });
});
