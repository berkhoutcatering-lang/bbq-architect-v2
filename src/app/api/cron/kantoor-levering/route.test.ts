/** Wat al geboekt is wordt eerst afgemaakt: een ochtend met veel facturen mag dat niet opschuiven. */
import type { NextRequest } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

const gang: string[] = [];
vi.mock('@/lib/supabase-server', () => ({ createServiceSupabase: () => ({}) }));
vi.mock('@/lib/cron/logboek', () => ({ metLogboek: (_: string, f: unknown) => f }));
vi.mock('@/lib/kantoor/dossier/boeken', () => ({ maakLeveringenAf: async () => { gang.push('afmaken'); return 1; } }));
vi.mock('@/lib/kantoor/dossier/levering', () => ({ magDraaien: () => true, maakHulp: () => ({}), draaiLevering: async () => { gang.push('lezen'); return { mislukt: 0 }; } }));
const { GET } = await import('./route');

afterEach(() => vi.unstubAllEnvs());

describe('de ronde van de leveringen', () => {
    it('maakt eerst af wat al geboekt is en leest daarna nieuwe facturen', async () => {
        vi.stubEnv('CRON_SECRET', 'proef');
        vi.stubEnv('VERCEL_ENV', 'production');
        const r = await GET({ headers: new Headers({ authorization: 'Bearer proef' }) } as NextRequest);
        expect(await r.json()).toMatchObject({ ok: true, afgemaakt: 1 });
        expect(gang).toEqual(['afmaken', 'lezen']);
    });
});
