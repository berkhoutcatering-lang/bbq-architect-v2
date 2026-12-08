// GET /api/mail/bijlage/[id]/[deel] — een bijlage uit Gmail, alleen voor de eigenaar.
// Een pdf of plaatje komt in beeld; elk ander soort bestand wordt een download en opent nooit in de browser.
import { NextRequest, NextResponse } from 'next/server';
import { GmailToegangFout } from '@/lib/souschef/gmail';
import { vindMailBijlage } from '@/lib/mail/bericht';
import { mailSessie } from '@/lib/mail/sessie';

export const runtime = 'nodejs';

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string; deel: string }> }) {
    const { id, deel } = await params;
    if (!/^[0-9a-f-]{36}$/i.test(id) || !/^[0-9.]{1,20}$/.test(deel)) return NextResponse.json({ error: 'Onbekende bijlage.' }, { status: 400 });
    const s = await mailSessie();
    if (s.ok === false) return NextResponse.json({ error: s.reden === 'koppelen' ? 'Koppel je Gmail opnieuw.' : 'Log opnieuw in.' }, { status: 401 });

    /* Met de sleutel van de gebruiker: RLS laat alleen zijn eigen mail zien. */
    const { data: mail } = await s.sb.from('mail_berichten').select('gmail_id').eq('id', id).maybeSingle();
    if (!mail) return NextResponse.json({ error: 'Onbekende mail.' }, { status: 404 });
    try {
        const bericht = await s.gmail.haalVol(mail.gmail_id as string);
        const b = bericht ? vindMailBijlage(bericht, deel) : null;
        const bytes = b ? await s.gmail.bijlage(mail.gmail_id as string, b.sleutel) : null;
        if (!b || !bytes) return NextResponse.json({ error: 'Deze bijlage is niet te openen.' }, { status: 404 });
        return new NextResponse(new Uint8Array(bytes), { headers: {
            /* Alleen pdf/jpeg/png/webp krijgen hun eigen soort. Al het andere gaat als kaal bestand naar Downloads: zo kan een
               meegestuurde html-pagina of svg nooit binnen BBQ Architect draaien. */
            'Content-Type': b.inBeeld ? b.soort : 'application/octet-stream',
            'Content-Disposition': `${b.inBeeld ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(b.naam)}`,
            'Cache-Control': 'private, no-store',
            'X-Content-Type-Options': 'nosniff',
        } });
    } catch (e) {
        if (e instanceof GmailToegangFout) return NextResponse.json({ error: 'Koppel je Gmail opnieuw.' }, { status: 401 });
        console.error('[mail/bijlage]', e instanceof Error ? e.message : e);
        return NextResponse.json({ error: 'De bijlage kon niet geladen worden.' }, { status: 502 });
    }
}
