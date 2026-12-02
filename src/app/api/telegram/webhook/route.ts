/**
 * POST /api/telegram/webhook
 *
 * Wat Telegram stuurt: /start <koppelcode> en de knoppen Gedaan / Morgen.
 * Zonder het juiste X-Telegram-Bot-Api-Secret-Token: 200 en verder niets, zodat
 * een vreemde niets leert. Alleen privégesprekken; een knop telt alleen uit het
 * gekoppelde gesprek. Altijd 200: anders blijft Telegram opnieuw proberen.
 */

import { NextRequest, NextResponse } from 'next/server';
import { createServiceSupabase } from '@/lib/supabase-server';
import { geheimKlopt, leesUpdate, maakStuur, verwerkUpdate, type Rpc } from '@/lib/telegram/bel';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
    if (!geheimKlopt(req.headers.get('x-telegram-bot-api-secret-token'), process.env.TELEGRAM_WEBHOOK_SECRET)) {
        return NextResponse.json({});
    }
    const token = process.env.TELEGRAM_BOT_TOKEN;
    if (!token) return NextResponse.json({});

    const u = leesUpdate(await req.json().catch(() => null));
    if (u.soort === 'negeer') return NextResponse.json({});

    const sb = createServiceSupabase();
    const rpc: Rpc = async (fn, args) => {
        const { data, error } = await sb.rpc(fn, args);
        return { data, error: error ? { message: error.message } : null };
    };
    try {
        await verwerkUpdate(u, { rpc, stuur: maakStuur(token) });
    } catch (e) {
        console.error('[telegram/webhook]', e instanceof Error ? e.message : 'onbekende fout');
    }
    return NextResponse.json({});
}
