/** GET /api/kantoor/week — wat er klaarligt om de week in te richten. Alleen lezen, met de rechten van de gebruiker zelf. */
import { toonbankLid } from '@/app/verkoop/toonbank/_lib/lid';
import { laadWeek } from '@/lib/kantoor/week/laden';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET() {
    const { supabase, orgId, isAdmin } = await toonbankLid();
    if (!orgId) return Response.json({ error: 'unauthorized' }, { status: 401 });
    const week = await laadWeek(supabase, orgId, new Date());
    /* Een medewerker richt de week mee in; de omzet is alleen voor de eigenaar. */
    return Response.json(isAdmin ? week : { ...week, rapport: null, mist: week.mist.filter((m) => m !== 'de omzet') }, { headers: { 'Cache-Control': 'private, no-store' } });
}
