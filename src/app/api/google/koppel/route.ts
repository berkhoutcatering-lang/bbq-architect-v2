// GET /api/google/koppel — stuurt je naar Google om BBQ Architect je Gmail te laten lezen, sorteren en versturen.
import { randomBytes } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { createServerSupabase } from '@/lib/supabase-server';
import { googleInlogUrl } from '@/lib/souschef/gmail';
import { googleInstellingen } from '@/lib/souschef/gmailServer';

export const runtime = 'nodejs';

/** Alleen terug naar een pad binnen BBQ Architect. */
const veiligTerug = (t: string | null) => (t && t.startsWith('/') && !t.startsWith('//') ? t : '/souschef');

export async function GET(req: NextRequest) {
    const terug = veiligTerug(req.nextUrl.searchParams.get('terug'));
    const sb = await createServerSupabase();
    const { data: { user } } = await sb.auth.getUser();
    if (!user) return NextResponse.redirect(new URL(`/login?redirect=${encodeURIComponent('/api/google/koppel?terug=' + terug)}`, req.nextUrl.origin));
    const g = googleInstellingen();
    if (!g) return NextResponse.redirect(new URL(`${terug}${terug.includes('?') ? '&' : '?'}gmail=niet_ingesteld`, req.nextUrl.origin));

    const staat = randomBytes(24).toString('base64url');
    const res = NextResponse.redirect(googleInlogUrl({ clientId: g.clientId, redirectUri: `${req.nextUrl.origin}/api/google/terug`, staat }));
    res.cookies.set('google_staat', JSON.stringify({ staat, terug }), { httpOnly: true, secure: req.nextUrl.protocol === 'https:', sameSite: 'lax', path: '/api/google', maxAge: 600 });
    return res;
}
