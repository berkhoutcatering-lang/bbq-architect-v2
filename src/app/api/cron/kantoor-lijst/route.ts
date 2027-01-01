/**
 * GET/POST /api/cron/kantoor-lijst
 *
 * Agentenkantoor, ochtendlijst (20 dec 2026): om 07:00 Amsterdamse tijd
 * hooguit drie keuzes klaarzetten en één pushmelding sturen.
 *
 * Vercel-cron rekent in UTC, dus er staan twee schema's (05:00 en 06:00 UTC):
 * de taak doet alleen iets als het in Amsterdam tussen 07:00 en 08:00 is
 * (winter- en zomertijd). Met ?forceer=1 draait hij meteen (voor een test).
 * Twee keer draaien = één lijst en één melding. De aanroep die niets doet staat wel in het
 * logboek, maar het onderhoud telt hem niet als gelopen (LIJST_UUR in lib/onderhoud/taken).
 *
 * Auth: CRON_SECRET header.
 */
import { NextRequest, NextResponse } from 'next/server';
import { createServiceSupabase } from '@/lib/supabase-server';
import { metLogboek } from '@/lib/cron/logboek';
import { LIJST_UUR } from '@/lib/onderhoud/taken';
import { maakOchtendlijsten } from '@/lib/kantoor/ochtendlijst';
import { webPushVerstuurder, type Verstuurder } from '@/lib/kantoor/pusher';

export const runtime = 'nodejs';
export const maxDuration = 60;

function amsterdamUur(nu: Date): number {
    return Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Amsterdam', hour: '2-digit', hour12: false }).format(nu));
}

async function run(req: NextRequest) {
    const cronSecret = process.env.CRON_SECRET;
    const provided = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    if (!cronSecret || provided !== cronSecret) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const nu = new Date();
    const forceer = req.nextUrl.searchParams.get('forceer') === '1';
    if (!forceer && amsterdamUur(nu) !== LIJST_UUR) {
        return NextResponse.json({ ok: true, overgeslagen: 'niet 07:00 in Amsterdam' });
    }
    let stuur: Verstuurder | null = null;
    let pushFout: string | null = null;
    try { stuur = await webPushVerstuurder(); } catch (e) { pushFout = e instanceof Error ? e.message : String(e); }

    const uitslag = await maakOchtendlijsten(createServiceSupabase(), stuur, nu);
    return NextResponse.json({ ok: uitslag.mislukt === 0, ...uitslag, push_fout: pushFout });
}

const gelogd = metLogboek('kantoor-lijst', run);
export const GET = gelogd;
export const POST = gelogd;
