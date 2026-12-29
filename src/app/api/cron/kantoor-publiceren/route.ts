/**
 * GET/POST /api/cron/kantoor-publiceren
 *
 * Bierketen, laatste stuk: nieuw bier krijgt prijsvergelijking, tekst, smaak en foto, wordt gekeurd en gaat op de site
 * als elke controle goed is. Schakelaar 'publiceren' op schaduw: alleen keuren. Zie src/lib/kantoor/publiceren/server.ts.
 *
 * Schema: 04:58 UTC, na de leveringen en vóór de ochtendlijst. Auth: CRON_SECRET header.
 */
import { NextRequest, NextResponse } from 'next/server';
import { metLogboek } from '@/lib/cron/logboek';
import { draaiPubliceren } from '@/lib/kantoor/publiceren/server';
import { createServiceSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const maxDuration = 300;
/** Daarna begint er geen nieuw bier meer. */
const TIJD_MS = 170_000;

async function run(req: NextRequest) {
    const geheim = process.env.CRON_SECRET;
    if (!geheim || req.headers.get('authorization') !== `Bearer ${geheim}`) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    /* De testversie deelt de live database. */
    if (process.env.VERCEL_ENV !== 'production') return NextResponse.json({ error: 'alleen op de echte site' }, { status: 403 });
    const start = Date.now();
    const uitslag = await draaiPubliceren(createServiceSupabase(), { tijdOp: () => Date.now() - start > TIJD_MS });
    return NextResponse.json({ ok: uitslag.fouten.length === 0, ...uitslag });
}

const gelogd = metLogboek('kantoor-publiceren', run);
export const GET = gelogd;
export const POST = gelogd;
