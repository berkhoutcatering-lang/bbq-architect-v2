/**
 * GET/POST /api/cron/kantoor-receptie
 *
 * Agentenkantoor, receptie (20 dec 2026): na het mail-ophalen de nieuwe mail
 * langs de Poortwachter. Onbekende facturen, aanvragen en offertes gaan naar
 * de Twijfelrechter (één AI-aanroep, hooguit 10 mails). Daarna stuurt de
 * Pusher meldingen voor kettingen die nu iets van jou nodig hebben.
 *
 * Schema: 04:50 UTC. Auth: CRON_SECRET header.
 */
import { NextRequest, NextResponse } from 'next/server';
import { createServiceSupabase } from '@/lib/supabase-server';
import { metLogboek } from '@/lib/cron/logboek';
import { draaiReceptie } from '@/lib/kantoor/receptie';
import { vraagTwijfelrechter } from '@/lib/kantoor/twijfelrechterServer';
import { stuurOpenMeldingen, webPushVerstuurder } from '@/lib/kantoor/pusher';

export const runtime = 'nodejs';
export const maxDuration = 60;

async function run(req: NextRequest) {
    const cronSecret = process.env.CRON_SECRET;
    const provided = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    if (!cronSecret || provided !== cronSecret) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const sb = createServiceSupabase();
    const receptie = await draaiReceptie(sb, vraagTwijfelrechter);

    let push: unknown = { overgeslagen: 'geen VAPID-sleutels' };
    try {
        push = await stuurOpenMeldingen(sb, await webPushVerstuurder());
    } catch (e) {
        push = { overgeslagen: e instanceof Error ? e.message : String(e) };
    }
    return NextResponse.json({ ok: receptie.mislukt === 0, mislukt: receptie.mislukt, fouten: receptie.fouten, receptie, push });
}

const gelogd = metLogboek('kantoor-receptie', run);
export const GET = gelogd;
export const POST = gelogd;
