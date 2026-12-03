// POST /api/scherm/aanmelden — een keukenscherm meldt zich met zijn eigen sleutel en krijgt een koppelcode.
import { NextResponse } from 'next/server';
import { checkRateLimit } from '@/lib/rateLimit';
import { createServiceSupabase } from '@/lib/supabase-server';
import { isSchermSleutel } from '@/lib/souschef/scherm';
import { meldSchermAan } from '@/lib/souschef/schermServer';

export const runtime = 'nodejs';

export async function POST(req: Request) {
    const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || req.headers.get('x-real-ip') || 'onbekend';
    const rl = checkRateLimit(`scherm-aanmelden:${ip}`, 5);
    if (!rl.allowed) return NextResponse.json({ error: 'Even wachten.' }, { status: 429, headers: { 'Retry-After': String(rl.resetInSeconds) } });
    const body = (await req.json().catch(() => null)) as { sleutel?: unknown } | null;
    if (!isSchermSleutel(body?.sleutel)) return NextResponse.json({ error: 'Ongeldige sleutel.' }, { status: 400 });
    try {
        return NextResponse.json(await meldSchermAan(createServiceSupabase(), body.sleutel), { headers: { 'Cache-Control': 'no-store' } });
    } catch (e) {
        console.error('[scherm/aanmelden]', e);
        return NextResponse.json({ error: 'Aanmelden lukte niet.' }, { status: 500 });
    }
}
