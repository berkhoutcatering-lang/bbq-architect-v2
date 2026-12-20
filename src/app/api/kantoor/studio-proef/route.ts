/**
 * GET /api/kantoor/studio-proef?naam=In%20The%20Steep%20-%20DDH%20Strata&cl=44
 *
 * Proef van de Studio (20 dec 2026): zoekt het bier bij Elings, maakt de
 * studiofoto en geeft de PNG terug. Slaat niets op. Alleen ingelogd.
 * Kop X-Studio-Stap zegt of Gemini meedeed of dat het bij stap 1 bleef.
 */
import { NextRequest } from 'next/server';
import { createServerSupabase } from '@/lib/supabase-server';
import { elingsFetch, zoekBijElings } from '@/lib/kantoor/elings';
import { studiofotoVoorBier } from '@/lib/kantoor/studio/elings';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 120;

export async function GET(req: NextRequest) {
    const sb = await createServerSupabase();
    const { data: { user } } = await sb.auth.getUser();
    if (!user) return Response.json({ error: 'unauthorized' }, { status: 401 });

    const naam = req.nextUrl.searchParams.get('naam')?.trim();
    const cl = Number(req.nextUrl.searchParams.get('cl') ?? '33');
    if (!naam) return Response.json({ error: 'naam ontbreekt' }, { status: 400 });

    const p = await zoekBijElings(naam, elingsFetch(), { inhoudCl: cl });
    if (!p) return Response.json({ error: `"${naam}" niet eenduidig gevonden bij Elings` }, { status: 404 });
    try {
        const u = await studiofotoVoorBier(p, cl);
        return new Response(new Uint8Array(u.png), {
            headers: { 'content-type': 'image/png', 'x-studio-stap': u.stap, 'x-studio-reden': encodeURIComponent(u.reden ?? ''), 'cache-control': 'no-store' },
        });
    } catch (e) {
        return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 422 });
    }
}
