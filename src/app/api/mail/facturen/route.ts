// POST /api/mail/facturen — leest van hooguit 3 open facturen de pdf uit (bedrag en datum), op de achtergrond na het laden van het scherm.
import { NextResponse } from 'next/server';
import { checkRateLimit } from '@/lib/rateLimit';
import { GmailToegangFout } from '@/lib/souschef/gmail';
import { leesOpenFacturen } from '@/lib/mail/factuurServer';
import { mailSessie } from '@/lib/mail/sessie';

export const runtime = 'nodejs';
export const maxDuration = 300;

export async function POST() {
    const s = await mailSessie();
    if (s.ok === false) return NextResponse.json({ gelezen: 0 });
    const rl = checkRateLimit(`mail-facturen:${s.userId}`, 6);
    if (!rl.allowed) return NextResponse.json({ gelezen: 0 });
    try {
        return NextResponse.json(await leesOpenFacturen(s.svc, s.gmail, { userId: s.userId, max: 3 }));
    } catch (e) {
        if (!(e instanceof GmailToegangFout)) console.error('[mail/facturen]', e instanceof Error ? e.message : e);
        return NextResponse.json({ gelezen: 0 });
    }
}
