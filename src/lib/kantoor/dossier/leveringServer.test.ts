import { afterEach, describe, expect, it, vi } from 'vitest';

const ai = vi.hoisted(() => ({ maak: vi.fn(), opties: [] as unknown[] }));
vi.mock('server-only', () => ({}));
vi.mock('@anthropic-ai/sdk', () => ({ default: class { messages = { create: ai.maak }; constructor(o: unknown) { ai.opties.push(o); } } }));
vi.mock('@/lib/aiUsageServer', () => ({ checkAiCostCapServer: async () => cap.stand }));
const svc = vi.hoisted(() => ({ gemaakt: 0 }));
vi.mock('@/lib/supabase-server', () => ({ createServiceSupabase: () => { svc.gemaakt++; return {}; } }));
const cap = { stand: { allowed: true } as { allowed: boolean; reason?: string } };

import { nepSupabase } from '../nepSupabase.test-helper';
import { NextRequest } from 'next/server';
import { GET } from '@/app/api/cron/kantoor-levering/route';
import { alleTaken } from '@/lib/onderhoud/taken';
import { LEVERING_MODEL, leesMetAi, MAAND_EUR, magBetaaldLezen, mailBijlagen } from './leveringServer';

afterEach(() => { vi.unstubAllEnvs(); ai.maak.mockReset(); ai.opties.length = 0; cap.stand = { allowed: true }; svc.gemaakt = 0; });

describe('Bijlagen uit Gmail', () => {
    const deel = (n: number, naam: string, mimeType: string) => ({ partId: String(n), filename: naam, mimeType, body: { attachmentId: `a${n}` }, headers: [] });
    const gmail = (delen: unknown[], bytes: (s: string) => Buffer | null = () => Buffer.from('x')) => ({ haalVol: async () => ({ id: 'g1', payload: { parts: delen } }), bijlage: async (_: string, s: string) => bytes(s) }) as never;
    it('haalt elk bestand op, ook een foto naast de pdf', async () => {
        const uit = await mailBijlagen(gmail([deel(1, 'f.pdf', 'application/pdf'), deel(2, 'bon.jpg', 'image/jpeg')]), 'g1');
        expect(uit.map((b) => [b.naam, b.mime, b.bytes?.length])).toEqual([['f.pdf', 'application/pdf', 1], ['bon.jpg', 'image/jpeg', 1]]);
    });
    it('te groot of weg is leeg, nooit overgeslagen', async () => {
        const uit = await mailBijlagen(gmail([deel(1, 'a.pdf', 'application/pdf'), deel(2, 'b.pdf', 'application/pdf')], (s) => (s === 'a1' ? Buffer.alloc(10_000_001) : null)), 'g1');
        expect(uit.map((b) => b.bytes)).toEqual([null, null]);
    });
    it('een mail die weg is of heel veel bijlagen heeft, is een fout', async () => {
        await expect(mailBijlagen({ haalVol: async () => null } as never, 'g1')).rejects.toThrow('niet meer');
        await expect(mailBijlagen(gmail(Array.from({ length: 21 }, (_, i) => deel(i, `${i}.pdf`, 'application/pdf'))), 'g1')).rejects.toThrow('te veel');
    });
});

describe('Kostenrem', () => {
    const nu = new Date('2026-12-23T05:00:00Z');
    const db = (eur: number) => nepSupabase({ ai_usage: [{ created_at: '2026-12-23T04:00:00Z', ketting: 'x', cost_eur_cents: 0, metadata: { kosten_eur: eur } }] }).client;
    it('mag onder de grens, niet erboven, niet zonder sleutel en niet als de maand op is', async () => {
        vi.stubEnv('ANTHROPIC_API_KEY', 'test');
        expect(await magBetaaldLezen(db(9.99), 'org', nu)).toBeNull();
        expect(await magBetaaldLezen(db(10), 'org', nu)).toContain('Noodrem');
        cap.stand = { allowed: false, reason: 'over_cap' };
        expect(await magBetaaldLezen(db(0), 'org', nu)).toContain('maand');
        cap.stand = { allowed: true };
        vi.stubEnv('ANTHROPIC_API_KEY', '');
        expect(await magBetaaldLezen(db(0), 'org', nu)).toContain('sleutel');
    });
    it('heeft een eigen maandgrens voor het lezen, ook als de app onbeperkt mag', async () => {
        vi.stubEnv('ANTHROPIC_API_KEY', 'test');
        const rij = (extra = {}) => ({ organization_id: 'org', ketting: 'levering', created_at: '2026-12-02T04:00:00Z', cost_eur_cents: 0, metadata: { kosten_eur: MAAND_EUR }, ...extra });
        expect(await magBetaaldLezen(nepSupabase({ ai_usage: [rij()] }).client, 'org', nu)).toContain('maand');
        for (const ander of [{ ketting: 'x' }, { created_at: '2026-11-30T04:00:00Z' }, { organization_id: 'b' }]) expect(await magBetaaldLezen(nepSupabase({ ai_usage: [rij(ander)] }).client, 'org', nu)).toBeNull();
        expect(await magBetaaldLezen(nepSupabase({ ai_usage: [rij({ metadata: {}, cost_eur_cents: 500 })] }).client, 'org', nu)).toContain('maand');
    });
    it('is de teller niet te lezen, dan lezen we niet', async () => {
        vi.stubEnv('ANTHROPIC_API_KEY', 'test');
        const stuk = { from: () => { const q: Record<string, unknown> = {}; for (const m of ['select', 'eq', 'gte', 'limit']) q[m] = () => q; q.then = (ok: (v: unknown) => unknown) => ok({ data: null, error: { message: 'weg' } }); return q; } } as never;
        await expect(magBetaaldLezen(stuk, 'org', nu)).rejects.toThrow('Kostenteller');
    });
});

describe('Eén AI-aanroep', () => {
    it('zonder herhaling, met de kosten geboekt op levering', async () => {
        vi.stubEnv('ANTHROPIC_API_KEY', 'test');
        ai.maak.mockResolvedValue({ model: 'claude-haiku-4-5-20251001', stop_reason: 'max_tokens', usage: { input_tokens: 10_000, output_tokens: 2000 }, content: [{ type: 'text', text: '{"blok":1}' }] });
        const { client, db } = nepSupabase();
        const r = await leesMetAi(client, 'org', 'Factuur 1');
        expect(r).toMatchObject({ antwoord: '{"blok":1}', afgekapt: true });
        expect((r as { kostenCents: number }).kostenCents).toBeGreaterThan(1);
        expect((r as { kostenCents: number }).kostenCents).toBeLessThan(5);
        expect(ai.maak).toHaveBeenCalledTimes(1);
        expect(ai.maak.mock.calls[0][0]).toMatchObject({ model: LEVERING_MODEL, max_tokens: 6000 });
        expect(ai.opties[0]).toMatchObject({ maxRetries: 0 });
        expect(db.ai_usage).toEqual([expect.objectContaining({ ketting: 'levering', klus: 'LEES-05', organization_id: 'org' })]);
        expect(JSON.stringify(db.ai_usage)).not.toContain('Factuur 1');
    });
});

describe('Als de AI niet antwoordt', () => {
    it('een foutcode is gratis, behalve als de vraag zelf fout is; zonder code weten we het niet', async () => {
        vi.stubEnv('ANTHROPIC_API_KEY', 'test');
        for (const [status, gratis] of [[429, true], [529, true], [401, true], [400, false], [undefined, false]] as const) {
            ai.maak.mockRejectedValue(Object.assign(new Error('geheim'), { status }));
            const r = await leesMetAi(nepSupabase().client, 'org', 'x');
            expect(r).toMatchObject({ gratis });
            expect(JSON.stringify(r)).not.toContain('geheim');
        }
    });
});

describe('De geplande taak', () => {
    const vraag = (h = 'Bearer geheim') => new NextRequest('https://x.test/api/cron/kantoor-levering', { headers: { authorization: h } });
    it('staat in het rooster, na het mail-ophalen en vóór de ochtendlijst', () => {
        expect(alleTaken().find((t) => t.taak === 'kantoor-levering')).toMatchObject({ rooster: '55 4 * * *', wat: 'Facturen meelezen (schaduw)' });
    });
    it('weigert zonder geheim, en raakt op de testversie de database niet aan', async () => {
        vi.stubEnv('CRON_SECRET', 'geheim');
        vi.stubEnv('VERCEL_ENV', 'production');
        expect((await GET(vraag('Bearer fout'))).status).toBe(401);
        vi.stubEnv('VERCEL_ENV', 'preview');
        vi.stubEnv('KANTOOR_LEVERING_LEZEN', 'aan');
        expect((await GET(vraag())).status).toBe(403);
        expect(svc.gemaakt).toBe(0);
    });
    it('staat uit zolang Mathijs hem niet aanzet', async () => {
        vi.stubEnv('CRON_SECRET', 'geheim');
        vi.stubEnv('VERCEL_ENV', 'production');
        const r = await GET(vraag());
        expect([r.status, await r.json()]).toEqual([200, { ok: true, staat: 'uit' }]);
        expect(ai.maak).not.toHaveBeenCalled();
    });
});
