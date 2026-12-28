import { beforeEach, describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { allergiePunten, eisAllergieControle } from './allergieslot';

const W = { vegetarisch: 0, veganistisch: 0, glutenvrij: 0, allergenen: [] as string[], overig: [] as string[] };
let order: Record<string, unknown>;
let rijen: Record<string, unknown>[];
let tabelFout: { code: string } | null;

/** Zoals JSONB: de sleutels komen in een andere volgorde terug dan ze erin gingen. */
const alsJsonb = (x: unknown): unknown => (Array.isArray(x) ? x.map(alsJsonb) : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.length - b.length || a.localeCompare(b)).map(([k, v]) => [k, alsJsonb(v)])) : x);

function sb(): SupabaseClient {
    const from = (tabel: string) => {
        const q = {
            select: () => q, eq: () => q,
            maybeSingle: async () => ({ data: order, error: null }),
            insert: async (r: Record<string, unknown>) => { rijen.push(alsJsonb(r) as Record<string, unknown>); return { error: null }; },
            then: (klaar: (r: unknown) => unknown) => klaar(tabel === 'winkel_allergie_controles' ? { data: tabelFout ? null : rijen, error: tabelFout } : { data: null, error: null }),
        };
        return q;
    };
    return { from } as unknown as SupabaseClient;
}
const regel = (id: number, extra: Record<string, unknown> = {}) => ({ id, artikel_id: `a${id}`, naam: `Proefschaal ${id}`, aantal: 2, klaar_op: '2027-01-05', toelichting: null, ...extra });
const vraag = (nagekeken = false, dag: string | null = '2027-01-05') => eisAllergieControle(sb(), { orgId: 'o', orderId: 1, dag, userId: 'u', naam: 'Proef', nagekeken });
beforeEach(() => { order = { wensen: { ...W, allergenen: ['noten'] }, opmerking: null, winkel_order_regels: [regel(1), regel(2), regel(3, { klaar_op: '2027-01-24' })] }; rijen = []; tabelFout = null; });

describe('het allergieslot', () => {
    it('zonder allergie of harde regel: gewoon klaar', async () => {
        order.wensen = W;
        expect(await vraag()).toEqual({ ok: true });
    });
    it('met een allergie: eerst nakijken; daarna klaar, met naam, en niet nog eens vragen', async () => {
        expect(await vraag()).toEqual({ ok: false, reden: 'nakijken', punten: ['allergie: noten'] });
        expect(rijen).toHaveLength(0);
        expect(await vraag(true)).toEqual({ ok: true });
        expect(rijen[0]).toMatchObject({ order_id: 1, nagekeken_door: 'u', nagekeken_naam: 'Proef', punten: ['allergie: noten'], inhoud: { dag: '2027-01-05', regels: [{ id: 1, artikel: 'a1', naam: 'Proefschaal 1', aantal: 2, toelichting: null }, { id: 2 }] } });
        expect(await vraag()).toEqual({ ok: true });
    });
    it('elke dag apart; terug naar een dag die al is nagekeken vraagt niets', async () => {
        await vraag(true);
        expect(await vraag(false, '2027-01-24')).toMatchObject({ reden: 'nakijken' });
        await vraag(true, '2027-01-24');
        expect(await vraag()).toEqual({ ok: true });
        expect(await vraag(false, '2027-01-24')).toEqual({ ok: true });
    });
    it.each([
        ['een ander aantal', [regel(1, { aantal: 3 }), regel(2)]],
        ['een regel erbij', [regel(1), regel(2), regel(4)]],
        ['een regel minder', [regel(1)]],
        ['een ander artikel', [regel(1, { artikel_id: 'b' }), regel(2)]],
        ['een andere naam op maat', [regel(1, { naam: 'Proefschaal met iets anders' }), regel(2)]],
        ['een andere toelichting', [regel(1, { toelichting: 'extra saus' }), regel(2)]],
    ])('%s: opnieuw kijken', async (_, regels) => {
        await vraag(true);
        order.winkel_order_regels = regels;
        expect(await vraag()).toMatchObject({ reden: 'nakijken' });
    });
    it('een andere volgorde of een regel op een andere dag verandert niets', async () => {
        order.winkel_order_regels = [regel(1, { toelichting: 'zonder noten' }), regel(2, { toelichting: 'glutenvrij brood' })];
        await vraag(true);
        order.winkel_order_regels = [...(order.winkel_order_regels as unknown[]), regel(3, { klaar_op: '2027-01-24' })].reverse();
        expect(await vraag()).toEqual({ ok: true });
    });
    it('na de eerste letters van een lange opmerking telt de rest ook', async () => {
        order.opmerking = `allergisch: ${'x'.repeat(300)} pinda`;
        await vraag(true);
        order.opmerking = `allergisch: ${'x'.repeat(300)} sesam`;
        expect(await vraag()).toMatchObject({ reden: 'nakijken' });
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
    it('alle passende teksten tellen, ook naast een ingevulde allergie, en geen tekst dubbel', () => {
        expect(allergiePunten({ ...W, allergenen: ['noten'] }, ['1× Proefschaal: zonder melk\nook allergisch voor sesam', 'zonder melk', 'geen ei'])).toEqual([
            'allergie: noten', 'opmerking: 1× Proefschaal: zonder melk\nook allergisch voor sesam', 'opmerking: geen ei']);
    });
    it('zonder de tabel: wel vragen, niet blokkeren na bevestiging; bij een storing niet openen', async () => {
        tabelFout = { code: 'PGRST205' };
        expect(await vraag()).toMatchObject({ reden: 'nakijken' });
        expect(await vraag(true)).toEqual({ ok: true });
        tabelFout = { code: '57014' };
        expect(await vraag(true)).toMatchObject({ ok: false, reden: 'fout' });
    });
});
