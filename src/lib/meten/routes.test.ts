import type { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const insert = vi.fn();
const from = vi.fn((_t: string) => ({ insert }));
let ingelogd = true;
vi.mock('@/lib/supabase-server', () => ({
    createServiceSupabase: () => ({ from }),
    createServerSupabase: async () => {
        const q = { select: () => q, eq: () => q, limit: () => q, maybeSingle: async () => ({ data: { organization_id: 'org' } }) };
        return { auth: { getUser: async () => ({ data: { user: ingelogd ? { id: 'u' } : null } }) }, from: () => q };
    },
}));

import { POST as fout } from '@/app/api/error-log/route';
import { POST as bezoek } from '@/app/api/activity/route';
import { POST as laadtijd } from '@/app/api/laadtijd/route';

const vraag = (body: unknown) => new Request('http://x/api', { method: 'POST', headers: { 'user-agent': 'UA' }, body: typeof body === 'string' ? body : JSON.stringify(body) }) as NextRequest;

describe('foutenlogboek en klikboek', () => {
    beforeEach(() => { ingelogd = true; from.mockClear(); insert.mockReset().mockResolvedValue({ error: null }); vi.stubEnv('VERCEL_ENV', 'production'); vi.spyOn(console, 'error').mockImplementation(() => {}); });
    afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

    it('bewaart een laadtijd zonder klantcodes, en alleen vanuit de echte app', async () => {
        const meting = { naam: 'LCP', ms: 812.4, oordeel: 'good', soort: 'navigate', pad: '/events/12?naam=x' };
        expect(await (await laadtijd(vraag(meting))).json()).toEqual({ bewaard: true });
        expect(insert).toHaveBeenCalledWith({ name: 'LCP', value_ms: 812, path: '/events/ID', rating: 'good', nav_type: 'navigate' });
        insert.mockClear();
        vi.stubEnv('VERCEL_ENV', 'preview');
        expect(await (await laadtijd(vraag(meting))).json()).toEqual({ bewaard: false });
        expect((await laadtijd(vraag({ naam: 'CLS', ms: 1, pad: '/' }))).status).toBe(400);
        expect(insert).not.toHaveBeenCalled();
    });
    it('bewaart een fout in error_logs', async () => {
        expect((await fout(vraag({ message: 'Kapot', page: '/events', test: false }))).status).toBe(200);
        expect(from).toHaveBeenCalledWith('error_logs');
        expect(insert).toHaveBeenCalledWith({ message: 'Kapot', stack: null, url: '/events', user_agent: 'UA' });
    });
    it('zegt het als bewaren mislukt', async () => {
        insert.mockResolvedValue({ error: { message: 'kolom bestaat niet' } });
        expect((await fout(vraag({ message: 'Kapot' }))).status).toBe(500);
        expect(console.error).toHaveBeenCalled();
    });
    it('weigert kapotte invoer en wie niet is ingelogd', async () => {
        expect((await fout(vraag('geen json'))).status).toBe(400);
        ingelogd = false;
        expect((await fout(vraag({ message: 'x' }))).status).toBe(401);
        expect(insert).not.toHaveBeenCalled();
    });
    it('alles buiten de echte app telt als test', async () => {
        vi.stubEnv('VERCEL_ENV', 'preview');
        await fout(vraag({ message: 'x', page: '/events' }));
        await bezoek(vraag({ action: 'page_visit', page: '/events' }));
        expect(insert.mock.calls[0][0].url).toBe('/events?test=1');
        expect(insert.mock.calls[1][0].metadata).toEqual({ test: true });
    });
    it('een gewoon bezoek krijgt geen merkje, een testbezoek wel', async () => {
        await bezoek(vraag({ action: 'page_visit', page: '/events', test: false }));
        await bezoek(vraag({ action: 'zoekbalk', page: '/events', metadata: { naar: '/klanten' }, test: true }));
        expect(insert.mock.calls[0][0]).toMatchObject({ organization_id: 'org', user_id: 'u', action: 'page_visit', page: '/events' });
        expect(insert.mock.calls.map((c) => c[0].metadata)).toEqual([{}, { naar: '/klanten', test: true }]);
    });
});
