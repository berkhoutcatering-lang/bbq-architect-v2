/**
 * GET/POST /api/cron/kantoor-levering
 *
 * Agentenkantoor, van factuur tot telling (22 dec 2026): leest de facturen van
 * drankleveranciers mee, rekent na en zet ze in een dossier. Boekt niets, stuurt
 * niets en vraagt niets; de uitkomst staat alleen in kantoor_ketens en kantoor_post.
 *
 * Staat uit. Aan: KANTOOR_LEVERING_LEZEN=aan in de productie-instellingen van
 * Vercel. Uit zetten: die regel weghalen. Zie src/lib/kantoor/dossier/levering.ts.
 *
 * Schema: 04:55 UTC, na het mail-ophalen. Auth: CRON_SECRET header.
 */
import { NextRequest, NextResponse } from 'next/server';
import { metLogboek } from '@/lib/cron/logboek';
import { draaiLevering, magDraaien } from '@/lib/kantoor/dossier/levering';
import { maakHulp } from '@/lib/kantoor/dossier/leveringServer';
import { createServiceSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const maxDuration = 300;
/** Daarna begint er geen nieuwe lezing meer; één lezing duurt hooguit anderhalve minuut. */
const TIJD_MS = 180_000;

async function run(req: NextRequest) {
    const geheim = process.env.CRON_SECRET;
    if (!geheim || req.headers.get('authorization') !== `Bearer ${geheim}`) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    /* De testversie deelt de live database. 403 schrijft ook geen regel in het logboek. */
    if (process.env.VERCEL_ENV !== 'production') return NextResponse.json({ error: 'alleen op de echte site' }, { status: 403 });
    if (!magDraaien(process.env)) return NextResponse.json({ ok: true, staat: 'uit' });

    const start = Date.now();
    const svc = createServiceSupabase();
    const uitslag = await draaiLevering(svc, maakHulp(svc), { tijdOp: () => Date.now() - start > TIJD_MS });
    return NextResponse.json({ ok: uitslag.mislukt === 0, staat: 'aan', ...uitslag });
}

const gelogd = metLogboek('kantoor-levering', run);
export const GET = gelogd;
export const POST = gelogd;
