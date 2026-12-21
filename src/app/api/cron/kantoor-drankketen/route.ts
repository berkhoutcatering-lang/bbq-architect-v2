/**
 * GET/POST /api/cron/kantoor-drankketen
 *
 * Agentenkantoor, drankketen in schaduw (20 dec 2026): na het mail-ophalen
 * (04:30 UTC) elke gelezen drankfactuur omzetten in een plan in
 * kantoor_ketens. Verandert niets aan producten, kassa of site.
 *
 * Schema: 05:00 UTC. Auth: CRON_SECRET header.
 */

import { NextRequest, NextResponse } from 'next/server';
import { createServiceSupabase } from '@/lib/supabase-server';
import { draaiDrankketen } from '@/lib/kantoor/drankketenServer';
import { metLogboek } from '@/lib/cron/logboek';
import { dbBoek } from '@/lib/kantoor/hotel/opdrachten';

export const runtime = 'nodejs';
export const maxDuration = 60;

async function run(req: NextRequest) {
    const cronSecret = process.env.CRON_SECRET;
    const provided = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    if (!cronSecret || provided !== cronSecret) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const svc = createServiceSupabase();
    const uitslag = await draaiDrankketen(svc, { boek: dbBoek(svc) });
    return NextResponse.json({ ok: uitslag.mislukt === 0, ...uitslag });
}

const gelogd = metLogboek('kantoor-drankketen', run);
export const GET = gelogd;
export const POST = gelogd;
