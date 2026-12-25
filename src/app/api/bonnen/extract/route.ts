// POST /api/bonnen/extract — een bon uitlezen voor de ingelogde gebruiker. Het lezen zelf staat in lib/server/bonExtract.ts.
import { NextRequest, NextResponse } from 'next/server';
import { createServerSupabase } from '@/lib/supabase-server';
import { leesBon, type ExtractRequest } from '@/lib/server/bonExtract';

export const runtime = 'nodejs';
export const maxDuration = 90; // Multi-pass ladder kan langer duren dan single-pass

export async function POST(req: NextRequest) {
    if (!process.env.ANTHROPIC_API_KEY) return NextResponse.json({ error: 'Geen API key' }, { status: 500 });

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
    if (!orgId) return NextResponse.json({ error: 'Geen organisatie' }, { status: 403 });

    let body: ExtractRequest;
    try {
        body = (await req.json()) as ExtractRequest;
    } catch {
        return NextResponse.json({ error: 'Ongeldige JSON body' }, { status: 400 });
    }
    return leesBon(body, { supabase, orgId, userId: user.id });
}
