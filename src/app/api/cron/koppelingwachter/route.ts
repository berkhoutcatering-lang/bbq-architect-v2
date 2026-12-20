/**
 * GET/POST /api/cron/koppelingwachter
 *
 * Onderhoud: elke ochtend nagaan of Gmail, Gemini, Elings en Metricool nog
 * werken, vóórdat iets stil uitvalt. Kost niets (geen beeld, geen AI).
 * De uitslag staat in cron_runs.uitslag; het onderhoudsscherm leest hem daar.
 *
 * Schema: 05:20 UTC. Auth: CRON_SECRET header.
 */
import { NextRequest, NextResponse } from 'next/server';
import { createServiceSupabase } from '@/lib/supabase-server';
import { metLogboek } from '@/lib/cron/logboek';
import { controleerKoppelingen } from '@/lib/onderhoud/koppelingen';

export const runtime = 'nodejs';
export const maxDuration = 60;

async function run(req: NextRequest) {
    const cronSecret = process.env.CRON_SECRET;
    const provided = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    if (!cronSecret || provided !== cronSecret) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const koppelingen = await controleerKoppelingen(createServiceSupabase());
    /* De taak zelf lukte; rode koppelingen zijn een uitslag, geen mislukte run. */
    return NextResponse.json({ ok: true, rood: koppelingen.filter((k) => k.kleur === 'rood').length, koppelingen });
}

const gelogd = metLogboek('koppelingwachter', run);
export const GET = gelogd;
export const POST = gelogd;
