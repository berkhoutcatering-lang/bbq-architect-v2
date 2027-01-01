import { describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { isDubbelNummer, prefixVan, vrijNummer } from './vrijNummer';

const db = (nummers: string[], fout = false) => ({ from: () => { const q: Record<string, unknown> = {}; for (const k of ['select', 'eq', 'order']) q[k] = () => q; q.range = async (a: number, b: number) => (fout ? { data: null, error: { message: 'stuk' } } : { data: nummers.slice(a, b + 1).map((nummer) => ({ nummer })), error: null }); return q; } }) as unknown as SupabaseClient;

describe('volgend nummer', () => {
    it('rekent met wat er in de database staat', async () => expect(await vrijNummer(db(['F2026-001', 'F2026-018', 'F2025-900']), 'facturen', 'org', 'F2026-')).toBe('F2026-019'));
    it('leest door voorbij 1000 nummers', async () => expect(await vrijNummer(db(Array.from({ length: 1005 }, (_, i) => `F2026-${i + 1}`)), 'facturen', 'org', 'F2026-')).toBe('F2026-1006'));
    it('geeft geen nummer als het lezen mislukt', async () => { await expect(vrijNummer(db([], true), 'facturen', 'org', 'F2026-')).rejects.toThrow(); });
    it('herkent een dubbel nummer en het voorvoegsel', () => {
        expect(isDubbelNummer({ code: '23505', message: 'duplicate key value violates unique constraint "facturen_org_nummer_unique"' })).toBe(true);
        expect(isDubbelNummer({ code: '23505', message: 'facturen_offerte_id_unique' })).toBe(false);
        expect(prefixVan('F2026-018')).toBe('F2026-');
    });
});
