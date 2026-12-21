/**
 * POST /api/telegram/herinneringen
 *
 * Het klokje van de souschef-notities: pg_cron roept dit elke 5 minuten aan via
 * pg_net (Vercel Hobby kent alleen dagelijkse crons). Claimt wat aan de beurt is
 * en stuurt per notitie één Telegram-bericht. ?proef=1 laat zien wat er gestuurd
 * zou worden, zonder te claimen of te sturen.
 *
 * Auth: Bearer HERINNERING_SECRET (bewust niet CRON_SECRET).
 */

import { NextRequest, NextResponse } from 'next/server';
import { createServiceSupabase } from '@/lib/supabase-server';
import { geheimKlopt, maakStuur, souschefUrl, verwerkHerinneringen, type Rpc } from '@/lib/telegram/bel';
import { metLogboek } from '@/lib/cron/logboek';

export const runtime = 'nodejs';
export const maxDuration = 60;

async function verwerk(req: NextRequest) {
    const gegeven = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    if (!geheimKlopt(gegeven, process.env.HERINNERING_SECRET)) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const proef = new URL(req.url).searchParams.get('proef') === '1';
    const token = process.env.TELEGRAM_BOT_TOKEN;
    if (!token && !proef) {
        return NextResponse.json({ error: 'TELEGRAM_BOT_TOKEN ontbreekt' }, { status: 500 });
    }

    const sb = createServiceSupabase();
    const rpc: Rpc = async (fn, args) => {
        const { data, error } = await sb.rpc(fn, args);
        return { data, error: error ? { message: error.message } : null };
    };
    try {
        const uit = await verwerkHerinneringen({ rpc, stuur: maakStuur(token ?? ''), souschefUrl: souschefUrl(), proef });
        return NextResponse.json(uit);
    } catch (e) {
        return NextResponse.json({ error: e instanceof Error ? e.message : 'onbekende fout' }, { status: 500 });
    }
}

/* Elke 5 minuten via pg_cron (souschef-bel): ook deze run komt in het logboek. */
export const POST = metLogboek('souschef-bel', verwerk);
