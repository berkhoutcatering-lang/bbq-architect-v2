/** GET /api/kantoor/bestelblad — per leverancier wat het kantoor voorstelt en wanneer het weg moet. Alleen lezen. */
import { toonbankLid } from '@/app/verkoop/toonbank/_lib/lid';
import { laadBestelblad } from '@/lib/kantoor/bestellen/laden';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET() {
    const { supabase, orgId } = await toonbankLid();
    if (!orgId) return Response.json({ error: 'unauthorized' }, { status: 401 });
    try {
        return Response.json(await laadBestelblad(supabase, orgId, new Date()), { headers: { 'Cache-Control': 'private, no-store' } });
    } catch (e) {
        console.error('[bestelblad]', e instanceof Error ? e.message : e);
        return Response.json({ error: 'Het bestelblad kon niet gelezen worden.' }, { status: 500 });
    }
}
