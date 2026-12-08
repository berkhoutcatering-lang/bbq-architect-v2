// POST /api/mail/vernieuw — haalt nieuwe mail op voor de ingelogde gebruiker en zet concepten klaar.
import { NextResponse } from 'next/server';
import { checkRateLimit } from '@/lib/rateLimit';
import { GmailToegangFout } from '@/lib/souschef/gmail';
import { mailRonde } from '@/lib/mail/ronde';
import { mailSessie } from '@/lib/mail/sessie';

export const runtime = 'nodejs';
export const maxDuration = 300;

export async function POST() {
    const s = await mailSessie();
    if (s.ok === false) {
        if (s.reden === 'koppelen') return NextResponse.json({ koppelen: s.waarom });
        return NextResponse.json({ error: 'Log opnieuw in.' }, { status: 401 });
    }
    const rl = checkRateLimit(`mail-vernieuw:${s.userId}`, 10);
    if (!rl.allowed) return NextResponse.json({ error: `Even rustig aan. Probeer het over ${rl.resetInSeconds}s opnieuw.` }, { status: 429 });
    try {
        return NextResponse.json({ ok: true, ...(await mailRonde(s.svc, s.gmail, { userId: s.userId, orgId: s.orgId, maxConcepten: 5 })) });
    } catch (e) {
        if (e instanceof GmailToegangFout) return NextResponse.json({ koppelen: 'verlopen' });
        console.error('[mail/vernieuw]', e instanceof Error ? e.message : e);
        return NextResponse.json({ error: 'Mail ophalen is niet gelukt. Probeer het zo opnieuw.' }, { status: 502 });
    }
}
