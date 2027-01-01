/**
 * POST /api/laadtijd — hoe snel een scherm er stond (LCP) en hoe snel een tik antwoord gaf (INP).
 *
 * Alleen het scherm en het getal, geen gebruiker en geen bedrijf. Alleen de echte app schrijft: een
 * testversie deelt de database en zou de cijfers vervuilen. De meting stond stil sinds 30 augustus 2026.
 */
import { NextResponse, type NextRequest } from 'next/server';
import { schoonPad } from '@/lib/meten/meten';
import { createServiceSupabase } from '@/lib/supabase-server';
import { withTenantAuth } from '@/lib/withTenantAuth';

const OORDEEL = ['good', 'needs-improvement', 'poor'];

export const POST = withTenantAuth(async function POST(req: NextRequest) {
    const b = await req.json().catch(() => null) as Record<string, unknown> | null;
    const ms = Number(b?.ms);
    if (!b || (b.naam !== 'LCP' && b.naam !== 'INP') || typeof b.pad !== 'string' || !Number.isFinite(ms) || ms < 0 || ms > 120_000) {
        return NextResponse.json({ error: 'Deze meting klopt niet.' }, { status: 400 });
    }
    if (process.env.VERCEL_ENV !== 'production' || b.test === true) return NextResponse.json({ bewaard: false });
    const { error } = await createServiceSupabase().from('cwv_metrics').insert({
        name: b.naam, value_ms: Math.round(ms), path: schoonPad(b.pad),
        rating: OORDEEL.includes(String(b.oordeel)) ? b.oordeel : null,
        nav_type: typeof b.soort === 'string' ? b.soort.slice(0, 40) : null,
    });
    if (error) console.error('[laadtijd] bewaren mislukt:', error.message);
    return NextResponse.json({ bewaard: !error });
});
