// GET /api/google/terug — Google stuurt je hier terug; het sleuteltje wordt versleuteld bewaard.
import { NextRequest, NextResponse } from 'next/server';
import { createServerSupabase, createServiceSupabase } from '@/lib/supabase-server';
import { GMAIL_SCOPE, mailUitIdToken, wisselCode } from '@/lib/souschef/gmail';
import { bewaarKoppeling, googleInstellingen } from '@/lib/souschef/gmailServer';

export const runtime = 'nodejs';

export async function GET(req: NextRequest) {
    const q = req.nextUrl.searchParams;
    let bewaard: { staat?: string; terug?: string } = {};
    try { bewaard = JSON.parse(req.cookies.get('google_staat')?.value ?? '{}'); } catch { /* leeg */ }
    const terug = bewaard.terug && bewaard.terug.startsWith('/') && !bewaard.terug.startsWith('//') ? bewaard.terug : '/souschef';
    const naar = (uitslag: string) => {
        const res = NextResponse.redirect(new URL(`${terug}${terug.includes('?') ? '&' : '?'}gmail=${uitslag}`, req.nextUrl.origin));
        res.cookies.delete({ name: 'google_staat', path: '/api/google' });
        return res;
    };

    if (q.get('error')) return naar('geweigerd');
    const code = q.get('code');
    if (!code || !bewaard.staat || q.get('state') !== bewaard.staat) return naar('mislukt');

    const sb = await createServerSupabase();
    const { data: { user } } = await sb.auth.getUser();
    if (!user) return naar('mislukt');
    const { data: lid } = await sb.from('organization_members').select('organization_id')
        .eq('user_id', user.id).eq('status', 'active').order('created_at').limit(1).maybeSingle();
    const g = googleInstellingen();
    if (!lid?.organization_id || !g) return naar('mislukt');

    try {
        const t = await wisselCode({ code, clientId: g.clientId, geheim: g.geheim, redirectUri: `${req.nextUrl.origin}/api/google/terug` });
        /* Vinkje "Gmail lezen" uitgezet op het Google-scherm? Dan heeft de souschef er niets aan. */
        if (!t.refresh_token || !(t.scope ?? '').includes(GMAIL_SCOPE)) return naar('geen_toestemming');
        await bewaarKoppeling(createServiceSupabase(), { userId: user.id, orgId: lid.organization_id as string, email: mailUitIdToken(t.id_token), refresh: t.refresh_token, scope: t.scope ?? '' });
        return naar('gekoppeld');
    } catch (e) {
        console.error('[google/terug]', e instanceof Error ? e.message : e);
        return naar('mislukt');
    }
}
