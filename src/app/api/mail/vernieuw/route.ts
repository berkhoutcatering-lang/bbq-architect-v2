// POST /api/mail/vernieuw — haalt nieuwe mail op voor de ingelogde gebruiker en zet concepten klaar.
// Een grote achterstand komt in porties: elke aanroep haalt een halve minuut op en geeft `nogTeDoen` terug; het scherm vraagt door.
// Loopt er al een ronde voor deze gebruiker, dan doet deze aanroep niets en zegt hij `bezig`; het scherm wacht en vraagt het opnieuw.
import { NextResponse } from 'next/server';
import { checkRateLimit } from '@/lib/rateLimit';
import { GmailToegangFout } from '@/lib/souschef/gmail';
import { mailRonde } from '@/lib/mail/ronde';
import { mailSessie } from '@/lib/mail/sessie';

export const runtime = 'nodejs';
export const maxDuration = 300;
/** Zo lang haalt één aanroep op. Kort genoeg om de mail die er al is snel te laten zien, lang genoeg om door te werken. */
const PORTIE_MS = 30_000;
/** Het slot hooguit tot Vercel deze aanroep stopt; een ronde die uitloopt (trage concepten, wachten op Google) houdt het dan zelf vast. */
const SLOT_MS = 290_000;

export async function POST() {
    const s = await mailSessie();
    if (s.ok === false) {
        if (s.reden === 'koppelen') return NextResponse.json({ koppelen: s.waarom });
        return NextResponse.json({ error: 'Log opnieuw in.' }, { status: 401 });
    }
    /* Ruim genoeg voor een scherm dat elke acht seconden navraagt of de andere ronde klaar is. */
    const rl = checkRateLimit(`mail-vernieuw:${s.userId}`, 20);
    if (!rl.allowed) return NextResponse.json({ error: `Even rustig aan. Probeer het over ${rl.resetInSeconds}s opnieuw.` }, { status: 429 });
    try {
        const r = await mailRonde(s.svc, s.gmail, { userId: s.userId, orgId: s.orgId, maxConcepten: 5, maxMs: PORTIE_MS, slotMs: SLOT_MS, hersorteren: true });
        if ('bezig' in r) return NextResponse.json({ ok: true, bezig: true, nieuw: 0, nogTeDoen: 0 });
        return NextResponse.json({ ok: true, ...r });
    } catch (e) {
        if (e instanceof GmailToegangFout) return NextResponse.json({ koppelen: 'verlopen' });
        console.error('[mail/vernieuw]', e instanceof Error ? e.message : e);
        return NextResponse.json({ error: 'Mail ophalen is niet gelukt. Probeer het zo opnieuw.' }, { status: 502 });
    }
}
