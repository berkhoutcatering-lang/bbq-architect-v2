/**
 * GET/POST /api/cron/onderhoud
 *
 * Onderhoud: de Logboeklezer zet per taak een bolletje (groen/oranje/rood).
 * Rode taken, rode koppelingen en kostenpieken worden een melding; nieuwe
 * foutmeldingen krijgen een uitleg van Claude Haiku (hooguit 3 per run,
 * kosten op de ketting "onderhoud").
 *
 * Schema: 05:40 UTC (06:40 in de winter), na de Koppelingwachter en vóór het
 * ochtendlijstje van 07:00. Auth: CRON_SECRET header.
 */
import { NextRequest, NextResponse } from 'next/server';
import { createServiceSupabase } from '@/lib/supabase-server';
import { metLogboek } from '@/lib/cron/logboek';
import { draaiOnderhoud } from '@/lib/onderhoud/server';

export const runtime = 'nodejs';
export const maxDuration = 60;

async function run(req: NextRequest) {
    const cronSecret = process.env.CRON_SECRET;
    const provided = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    if (!cronSecret || provided !== cronSecret) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    return NextResponse.json(await draaiOnderhoud(createServiceSupabase()));
}

const gelogd = metLogboek('onderhoud', run);
export const GET = gelogd;
export const POST = gelogd;
