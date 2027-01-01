/** GET /api/kantoor/cijfers — het weekrapport en de stand van de btw. Alleen lezen, met de rechten van de gebruiker zelf. */
import { toonbankLid } from '@/app/verkoop/toonbank/_lib/lid';
import { laadCijfers } from '@/lib/kantoor/cijfers/laden';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET() {
    const { supabase, orgId, isAdmin } = await toonbankLid();
    if (!orgId) return Response.json({ error: 'unauthorized' }, { status: 401 });
    /* Omzet en btw: alleen voor de eigenaar. */
    if (!isAdmin) return Response.json({ error: 'Geen toegang' }, { status: 403 });
    return Response.json(await laadCijfers(supabase, orgId, new Date()), { headers: { 'Cache-Control': 'private, no-store' } });
}
