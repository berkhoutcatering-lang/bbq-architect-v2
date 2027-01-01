/**
 * Een geaccepteerde offerte maakt geen HACCP-rijen meer aan, en de AI-assistent
 * krijgt de oude klaargezette rijen van 0,0 °C niet te zien als metingen.
 * Alle gegevens zijn verzonnen.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextRequest } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';

type Rij = Record<string, unknown>;
let db: Record<string, Rij[]> = {};
let bewaard: { tabel: string; rijen: Rij[] }[] = [];

/** Filtert, sorteert en kapt af zoals de echte database; onthoudt wat er bewaard wordt. */
function nepDatabase() {
    return {
        auth: { getUser: async () => ({ data: { user: { id: 'kok-1' } } }) },
        rpc: () => ({ single: async () => ({ data: null, error: null }) }),
        from(tabel: string) {
            const eisen: ((r: Rij) => boolean)[] = [];
            let volgorde: { k: string; op: boolean } | null = null;
            let max = Infinity;
            let nieuw: Rij[] | null = null;
            const klaar = () => {
                if (nieuw) return { data: nieuw.map((r, i) => ({ id: i + 1, ...r })), error: null };
                const rijen = (db[tabel] ?? []).filter((r) => eisen.every((e) => e(r)));
                if (volgorde) {
                    const { k, op } = volgorde;
                    rijen.sort((a, b) => String(a[k]).localeCompare(String(b[k])) * (op ? 1 : -1));
                }
                return { data: rijen.slice(0, max), error: null };
            };
            const een = async () => ({ data: klaar().data[0] ?? null, error: null });
            const q = {
                select: () => q, or: () => q, update: () => q, delete: () => q, gt: () => q, lt: () => q, lte: () => q,
                insert: (r: Rij | Rij[]) => { nieuw = Array.isArray(r) ? r : [r]; bewaard.push({ tabel, rijen: nieuw }); return q; },
                upsert: (r: Rij | Rij[]) => q.insert(r),
                eq: (k: string, v: unknown) => { eisen.push((r) => String(r[k]) === String(v)); return q; },
                in: (k: string, v: unknown[]) => { eisen.push((r) => v.includes(r[k])); return q; },
                is: (k: string, v: unknown) => { eisen.push((r) => (r[k] ?? null) === v); return q; },
                not: (k: string) => { eisen.push((r) => r[k] != null); return q; },
                gte: (k: string, v: string) => { eisen.push((r) => String(r[k]) >= v); return q; },
                order: (k: string, o?: { ascending?: boolean }) => { volgorde ??= { k, op: o?.ascending !== false }; return q; },
                limit: (n: number) => { max = n; return q; },
                single: een, maybeSingle: een,
                then: (ok: (a: ReturnType<typeof klaar>) => unknown, fout?: (e: unknown) => unknown) => Promise.resolve().then(klaar).then(ok, fout),
            };
            return q;
        },
    };
}
vi.mock('@/lib/supabase-server', () => ({ createServerSupabase: async () => nepDatabase() }));

import { POST as aiUitvoeren } from '@/app/api/ai-execute/route';
import { runAcceptanceWorkflow } from '@/lib/acceptance-workflow';
import { formatContextForPrompt, loadPageContextData } from '@/lib/ai-actions';

const KLUS = 7;
const vandaag = new Date().toISOString().slice(0, 10);
const sb = () => nepDatabase() as unknown as SupabaseClient;
const klaargezet = (id: number, over: Rij = {}): Rij => ({
    id, event_id: KLUS, datum: vandaag, tijd: '', wat: 'Klaargezet gerecht', temp: 0, status: 'ok', confirmed_by_user_id: null, auto_logged: true, ...over,
});
const gemeten = (id: number, over: Rij = {}): Rij => ({
    id, event_id: KLUS, datum: vandaag, tijd: '16:05', wat: 'Kippendij', temp: 78.4, status: 'ok', confirmed_by_user_id: 'kok-1', auto_logged: false, ...over,
});

beforeEach(() => {
    bewaard = [];
    db = {
        events: [{ id: KLUS, name: 'Proefklus', date: vandaag, guests: 20, status: 'confirmed', menu: ['Kippendij'] }],
        haccp_records: [klaargezet(1), klaargezet(2, { auto_logged: false }), gemeten(3)],
    };
});

describe('geaccepteerde offerte', () => {
    it('zet geen HACCP-rijen klaar, en doet de andere stappen nog wel', async () => {
        const uitkomst = await runAcceptanceWorkflow(sb(), {
            eventId: KLUS, offerteId: 1, settings: null, facturenCount: 0, facturenNummers: [],
            offerteData: { client_naam: 'Proefklant', aantal_gasten: 20, items: [], menu_selectie: { hoofdgerechten: ['Kippendij'] } },
        });
        const tabellen = bewaard.map((b) => b.tabel);
        expect(tabellen).not.toContain('haccp_records');
        expect(uitkomst).not.toHaveProperty('haccp');
        expect(tabellen).toEqual(expect.arrayContaining(['facturen', 'courses']));
        /* Een verschoven volgorde zou hier de uitkomst van een andere stap laten zien. */
        expect(uitkomst.courses).toHaveProperty('count');
        expect(uitkomst.logistics).not.toHaveProperty('count');
    });
});

describe('de AI-assistent', () => {
    it.each([['/haccp', 'haccp_records'], [`/events/${KLUS}/hub`, 'haccp_records'], ['/events/[id]/service', 'haccp_vandaag']] as const)(
        'krijgt op %s alleen echte metingen', async (pad, veld) => {
            const ctx = await loadPageContextData(pad, sb());
            expect(ctx?.[veld]?.map((r) => r.id)).toEqual([3]);
            const tekst = formatContextForPrompt(ctx);
            expect(tekst).toContain('Kippendij | 78.4');
            expect(tekst).not.toContain('Klaargezet');
        });

    it('mist geen echte meting achter een rij klaargezette', async () => {
        db.haccp_records = [...Array.from({ length: 40 }, (_, i) => klaargezet(i + 10)), gemeten(3, { datum: '2026-01-02' })];
        expect((await loadPageContextData('/haccp', sb()))?.haccp_records?.map((r) => r.id)).toEqual([3]);
    });

    it('leest een gemeten 0 °C als 0, niet als onbekend', async () => {
        db.haccp_records = [gemeten(3, { wat: 'Koelcel', temp: 0 })];
        expect(formatContextForPrompt(await loadPageContextData('/haccp', sb()))).toContain('Koelcel | 0°C');
        expect(formatContextForPrompt(await loadPageContextData('/events/[id]/service', sb()))).toContain('Koelcel | 0°C');
    });

    it('telt in de briefing alleen echte metingen', async () => {
        const vraag = new Request('http://proef.test/api/ai-execute', { method: 'POST', body: JSON.stringify({ tool: 'generateEventBriefing', params: { event_id: KLUS } }) });
        const { result } = await (await aiUitvoeren(vraag as unknown as NextRequest)).json();
        expect(result.haccp_count).toBe(1);
    });
});
