/** GET /api/kantoor/week — wat er klaarligt om de week in te richten. Alleen lezen, met de rechten van de gebruiker zelf. */
import { toonbankLid } from '@/app/verkoop/toonbank/_lib/lid';
import { laadWeek } from '@/lib/kantoor/week/laden';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET() {
    const { supabase, orgId } = await toonbankLid();
    if (!orgId) return Response.json({ error: 'unauthorized' }, { status: 401 });
    return Response.json(await laadWeek(supabase, orgId, new Date()), { headers: { 'Cache-Control': 'private, no-store' } });
}
