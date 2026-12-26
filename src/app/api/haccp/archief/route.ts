/**
 * GET /api/haccp/archief — alle echte metingen met de klus waar ze bij horen.
 * Met ?eventId=N alleen die van één klus, voor de klushub.
 *
 * Mislukt het ophalen, dan een fout en geen lege lijst: "er is niets gemeten" is
 * bij een controle iets anders dan "het laden lukte niet".
 */
import type { NextRequest } from 'next/server';
import { createServerSupabase } from '@/lib/supabase-server';
import { getHaccpMetingen, getKlussenVoorMetingen } from '@/lib/dal/haccp';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
    const klus = new URL(req.url).searchParams.get('eventId');
    if (klus !== null && !/^\d+$/.test(klus)) return Response.json({ error: 'eventId ongeldig' }, { status: 400 });

    const sb = await createServerSupabase();
    const { data: { user } } = await sb.auth.getUser();
    if (!user) return Response.json({ error: 'unauthorized' }, { status: 401 });

    const { data: membership } = await sb
        .from('organization_members')
        .select('organization_id')
        .eq('user_id', user.id)
        .eq('status', 'active')
        .limit(1);
    const orgId = membership?.[0]?.organization_id;
    if (!orgId) return Response.json({ error: 'no active organization' }, { status: 403 });

    try {
        const metingen = await getHaccpMetingen(sb, orgId, klus === null ? {} : { eventId: Number(klus) });
        return Response.json({ metingen, klussen: await getKlussenVoorMetingen(sb, orgId, metingen) });
    } catch (e) {
        console.error('[haccp/archief]', (e as Error).message);
        return Response.json({ error: 'ophalen mislukt' }, { status: 500 });
    }
}
