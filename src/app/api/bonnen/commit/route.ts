// POST /api/bonnen/commit — een uitgelezen bon bewaren voor de ingelogde gebruiker. Het bewaren zelf staat in lib/server/bonCommit.ts.
import { NextRequest, NextResponse } from 'next/server';
import { createServerSupabase } from '@/lib/supabase-server';
import { bewaarBon } from '@/lib/server/bonCommit';

export const runtime = 'nodejs';
export const maxDuration = 15;

export async function POST(req: NextRequest) {
    const supabase = await createServerSupabase();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: 'Niet ingelogd' }, { status: 401 });

    const { data: leden } = await supabase
        .from('organization_members')
        .select('organization_id')
        .eq('user_id', user.id)
        .eq('status', 'active')
        .limit(1);
    const orgId = leden?.[0]?.organization_id as string | undefined;
    if (!orgId) return NextResponse.json({ error: 'Geen actieve organisatie' }, { status: 403 });

    return bewaarBon(await req.json().catch(() => null), { supabase, orgId });
}
