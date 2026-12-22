/** GET /api/kantoor/stand — de stand van het hotel voor het beginscherm op de pc. Alleen lezen, alleen voor de eigenaar. */
import { standVoorScherm } from '@/app/kantoor/_hotel/toegang';

export const dynamic = 'force-dynamic';

export async function GET() {
    const uit = await standVoorScherm();
    if (!uit) return Response.json({ error: 'unauthorized' }, { status: 401 });
    return Response.json(uit, { headers: { 'Cache-Control': 'private, no-store' } });
}
