/**
 * /api/kantoor/push — deze telefoon aan- of afmelden voor kantoormeldingen. Alleen voor de eigenaar.
 * POST { endpoint, keys: { p256dh, auth }, apparaat? }   DELETE { endpoint }
 * POST ?test=1 stuurt meteen een proefmelding naar je telefoons.
 */
import { NextRequest, NextResponse } from 'next/server';
import { withTenantAuth, type TenantAuthCtx } from '@/lib/withTenantAuth';
import { createServiceSupabase } from '@/lib/supabase-server';
import { eigenaren, pushNaarOrg, webPushVerstuurder } from '@/lib/kantoor/pusher';

export const runtime = 'nodejs';

export const POST = withTenantAuth(async (req: NextRequest, { orgId, userId }: TenantAuthCtx) => {
    const sb = createServiceSupabase();
    if (!(await eigenaren(sb, orgId)).includes(userId)) return NextResponse.json({ error: 'Alleen de eigenaar krijgt meldingen van het kantoor.' }, { status: 403 });
    if (req.nextUrl.searchParams.get('test') === '1') {
        try {
            const r = await pushNaarOrg(sb, orgId, { title: 'Proefmelding', body: 'Het kantoor kan je bereiken.', url: '/kantoor/vandaag', tag: 'kantoor-proef' }, await webPushVerstuurder(), userId);
            return NextResponse.json({ ok: r.verstuurd > 0, ...r });
        } catch (e) {
            return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
        }
    }
    const b = (await req.json().catch(() => null)) as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown }; apparaat?: unknown } | null;
    const endpoint = typeof b?.endpoint === 'string' && b.endpoint.startsWith('https://') ? b.endpoint : null;
    const p256dh = typeof b?.keys?.p256dh === 'string' ? b.keys.p256dh : null;
    const auth = typeof b?.keys?.auth === 'string' ? b.keys.auth : null;
    if (!endpoint || !p256dh || !auth) return NextResponse.json({ error: 'Ongeldig abonnement' }, { status: 400 });
    const { error } = await sb.from('kantoor_push_abonnementen').upsert(
        { organization_id: orgId, user_id: userId, endpoint, p256dh, auth, apparaat: typeof b?.apparaat === 'string' ? b.apparaat.slice(0, 120) : null },
        { onConflict: 'endpoint' },
    );
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true });
});

export const DELETE = withTenantAuth(async (req: NextRequest, { orgId, userId }: TenantAuthCtx) => {
    const b = (await req.json().catch(() => null)) as { endpoint?: unknown } | null;
    if (typeof b?.endpoint !== 'string') return NextResponse.json({ error: 'endpoint nodig' }, { status: 400 });
    await createServiceSupabase().from('kantoor_push_abonnementen').delete().eq('organization_id', orgId).eq('user_id', userId).eq('endpoint', b.endpoint);
    return NextResponse.json({ ok: true });
});
