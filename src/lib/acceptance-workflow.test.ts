import { describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { autoCreateFactuur } from './acceptance-workflow';

type Rij = Record<string, unknown>;
/** Kleine namaakdatabase voor `facturen`: uniek op nummer en op offerte_id, zoals de echte. */
function db(rijen: Rij[], opties: { leesfout?: boolean; tussendoor?: () => void } = {}) {
    let volgende = 100;
    const vraag = () => {
        const eisen: ((r: Rij) => boolean)[] = [];
        const uit = () => (opties.leesfout ? { data: null, error: { message: 'geen verbinding' } } : { data: rijen.filter((r) => eisen.every((e) => e(r))), error: null });
        const q: Rij = {
            select: () => q, order: () => q,
            eq: (k: string, v: unknown) => { eisen.push((r) => (k === 'items' ? JSON.stringify(r[k]) : r[k]) === v); return q; },
            is: (k: string) => { eisen.push((r) => r[k] == null); return q; },
            limit: async () => uit(), range: async () => uit(),
            update: (v: Rij) => ({ eq: async (_k: string, id: unknown) => { Object.assign(rijen.find((r) => r.id === id) ?? {}, v); return { error: null }; } }),
            insert: (v: Rij) => ({ select: () => ({ single: async () => {
                opties.tussendoor?.(); opties.tussendoor = undefined;
                if (rijen.some((r) => r.nummer === v.nummer)) return { data: null, error: { code: '23505', message: 'facturen_org_nummer_unique' } };
                if (rijen.some((r) => r.offerte_id && r.offerte_id === v.offerte_id)) return { data: null, error: { code: '23505', message: 'facturen_offerte_id_unique' } };
                const nieuw = { ...v, id: volgende++ }; rijen.push(nieuw); return { data: { id: nieuw.id }, error: null };
            } }) }),
        };
        return q;
    };
    return { from: vraag } as unknown as SupabaseClient;
}
const items = [{ desc: 'Proefregel', qty: 1, prijs: 10, btw: 9 }];
const opdracht = (offerteId: number, eventId: number | null = null) => ({ offerteId, eventId, offerteData: { client_naam: 'Proefklant', items, organization_id: 'org' }, settings: { factuur_prefix: 'F2026-' }, facturenNummers: ['F2026-001'] });

describe('factuur bij een geaccepteerde offerte', () => {
    it('neemt het nummer uit de database, niet van het scherm', async () => {
        const rijen: Rij[] = [{ id: 1, nummer: 'F2026-007', organization_id: 'org', offerte_id: 3 }];
        expect((await autoCreateFactuur(db(rijen), opdracht(9))).message).toBe('Factuur F2026-008 aangemaakt');
    });
    it('maakt geen tweede factuur als je nog eens drukt, en koppelt het event alsnog', async () => {
        const rijen: Rij[] = [];
        const eerst = await autoCreateFactuur(db(rijen), opdracht(9));
        expect(await autoCreateFactuur(db(rijen), opdracht(9, 4))).toMatchObject({ success: true, message: 'Factuur bestond al', factuurId: eerst.factuurId });
        expect(rijen).toHaveLength(1);
        expect(rijen[0].event_id).toBe(4);
    });
    it('probeert het volgende nummer als een ander toestel net eerder was', async () => {
        const rijen: Rij[] = [];
        const uit = await autoCreateFactuur(db(rijen, { tussendoor: () => rijen.push({ id: 2, nummer: 'F2026-001', organization_id: 'org', offerte_id: 5 }) }), opdracht(9));
        expect(uit.message).toBe('Factuur F2026-002 aangemaakt');
    });
    it('geeft een vaste klant met dezelfde regels gewoon een eigen factuur', async () => {
        const rijen: Rij[] = [{ id: 1, nummer: 'F2026-001', organization_id: 'org', client_naam: 'Proefklant', items, offerte_id: 3 }];
        expect((await autoCreateFactuur(db(rijen), opdracht(9))).message).toBe('Factuur F2026-002 aangemaakt');
    });
    it('maakt niets als het zoeken mislukt', async () => {
        const rijen: Rij[] = [];
        expect((await autoCreateFactuur(db(rijen, { leesfout: true }), opdracht(9))).success).toBe(false);
        expect(rijen).toHaveLength(0);
    });
});
