/**
 * GET /api/haccp/archief — alle echte metingen met de klus waar ze bij horen.
 *
 * Mislukt het ophalen, dan een fout en geen lege lijst: "er is niets gemeten" is
 * bij een controle iets anders dan "het laden lukte niet".
 */
import { createServerSupabase } from '@/lib/supabase-server';
import { getHaccpMetingen, getKlussenVoorMetingen } from '@/lib/dal/haccp';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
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
        const metingen = await getHaccpMetingen(sb, orgId);
        return Response.json({ metingen, klussen: await getKlussenVoorMetingen(sb, orgId, metingen) });
    } catch (e) {
        console.error('[haccp/archief]', (e as Error).message);
        return Response.json({ error: 'ophalen mislukt' }, { status: 500 });
    }
}
