import { beforeEach, describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { allergiePunten, eisAllergieControle } from './allergieslot';

const W = { vegetarisch: 0, veganistisch: 0, glutenvrij: 0, allergenen: [] as string[], overig: [] as string[] };
let order: Record<string, unknown>;
let rijen: { punten: unknown; [k: string]: unknown }[];
let tabelFout: { code: string } | null;

function sb(): SupabaseClient {
    const from = (tabel: string) => {
        const q = {
            select: () => q, eq: () => q, order: () => q, limit: () => q,
            maybeSingle: async () => (tabel === 'winkel_orders' ? { data: order, error: null } : { data: rijen.at(-1) ?? null, error: tabelFout }),
            insert: async (r: { punten: unknown }) => { rijen.push(r); return { error: null }; },
        };
        return q;
    };
    return { from } as unknown as SupabaseClient;
}
const vraag = (nagekeken = false) => eisAllergieControle(sb(), { orgId: 'o', orderId: 1, userId: 'u', naam: 'Proef', nagekeken });
beforeEach(() => { order = { wensen: { ...W, allergenen: ['noten'] }, opmerking: null, winkel_order_regels: [] }; rijen = []; tabelFout = null; });

describe('het allergieslot', () => {
    it('zonder allergie of harde regel: gewoon klaar', async () => {
        order.wensen = W;
        expect(await vraag()).toEqual({ ok: true });
    });
    it('met een allergie: eerst nakijken; daarna klaar, met naam, en niet nog eens vragen', async () => {
        expect(await vraag()).toEqual({ ok: false, reden: 'nakijken', punten: ['allergie: noten'] });
        expect(rijen).toHaveLength(0);
        expect(await vraag(true)).toEqual({ ok: true });
        expect(rijen[0]).toMatchObject({ order_id: 1, nagekeken_door: 'u', nagekeken_naam: 'Proef', punten: ['allergie: noten'] });
        expect(await vraag()).toEqual({ ok: true });
    });
    it('verandert de allergie daarna, dan opnieuw kijken', async () => {
        await vraag(true);
        order.wensen = { ...W, allergenen: ['noten', 'lactose'] };
        expect(await vraag()).toMatchObject({ reden: 'nakijken' });
    });
    it('een allergie die alleen in de opmerking staat, telt ook', () => {
        expect(allergiePunten(W, ['Graag dun gesneden', 'mijn zoon is allergisch voor pinda'])).toEqual(['opmerking: mijn zoon is allergisch voor pinda']);
        expect(allergiePunten(W, ['Graag dun gesneden'])).toEqual([]);
    });
    it('zonder de tabel: wel vragen, niet blokkeren na bevestiging; bij een storing niet openen', async () => {
        tabelFout = { code: 'PGRST205' };
        expect(await vraag()).toMatchObject({ reden: 'nakijken' });
        expect(await vraag(true)).toEqual({ ok: true });
        tabelFout = { code: '57014' };
        expect(await vraag(true)).toMatchObject({ ok: false, reden: 'fout' });
    });
});
