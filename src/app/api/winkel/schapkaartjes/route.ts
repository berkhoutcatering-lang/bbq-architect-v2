/**
 * GET /api/winkel/schapkaartjes            de print-pdf met een schapkaartje voor elk bier dat verkocht wordt
 * GET /api/winkel/schapkaartjes?slugs=a,b  alleen deze bieren
 * GET /api/winkel/schapkaartjes?lijst=1    wat er mist, als lijst
 *
 * Alleen voor een lid. Leest alleen; er wordt niets bewaard of veranderd.
 */
import { NextRequest } from 'next/server';
import { haalBierkaartjes } from '@/lib/kantoor/content/bierkaartjes';
import { kaartjesPdf } from '@/lib/kantoor/content/kaartje';
import { isKantoorLid } from '@/lib/kantoorLid';
import { kantoorOrg } from '@/lib/onderhoud/server';
import { createServerSupabase, createServiceSupabase } from '@/lib/supabase-server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 60;

export async function GET(req: NextRequest) {
    const sb = await createServerSupabase();
    const { data: { user } } = await sb.auth.getUser();
    if (!user) return Response.json({ error: 'Log eerst in.' }, { status: 401 });
    if (!(await isKantoorLid(sb, user))) return Response.json({ error: 'Dit mag alleen een lid van de winkel.' }, { status: 403 });
    const org = await kantoorOrg(createServiceSupabase());
    const slugs = req.nextUrl.searchParams.get('slugs')?.split(',').map((s) => s.trim()).filter(Boolean);
    try {
        const { kaarten, mist } = await haalBierkaartjes(sb, org!, slugs);
        if (req.nextUrl.searchParams.get('lijst') === '1') return Response.json({ kaartjes: kaarten.map((k) => k.slug), mist });
        if (!kaarten.length) return Response.json({ error: 'Er is nog geen bier met alles voor een kaartje.', mist }, { status: 404 });
        const { pdf } = kaartjesPdf(kaarten);
        return new Response(new Uint8Array(pdf), { headers: { 'content-type': 'application/pdf', 'content-disposition': 'inline; filename="schapkaartjes-bier.pdf"', 'cache-control': 'no-store' } });
    } catch (e) {
        console.error('[winkel] schapkaartjes:', e);
        return Response.json({ error: 'De kaartjes maken lukte niet. Probeer het zo nog eens.' }, { status: 500 });
    }
}
