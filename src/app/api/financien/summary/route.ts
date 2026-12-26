/**
 * GET /api/financien/summary — de laatste zin voor het eigen bedrijf, voor de strook op Financiën.
 *
 * Alleen lezen. De zin wordt elke ochtend gemaakt door /api/cron/financien-summary. Is hij ouder dan twee
 * dagen, dan geven we niets terug: een oude zin met oude bedragen hoort niet bovenaan te staan.
 */
import { NextResponse } from 'next/server';
import { isVers } from '@/lib/financien/overzicht';
import { createServerSupabase } from '@/lib/supabase-server';
import { amsterdamDag } from '@/lib/today/vandaagBlokken';

export const runtime = 'nodejs';

export async function GET() {
    const supabase = await createServerSupabase();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: 'Niet ingelogd' }, { status: 401 });

    const { data: membership } = await supabase
        .from('organization_members').select('organization_id')
        .eq('user_id', user.id).eq('status', 'active').limit(1).maybeSingle();
    if (!membership) return NextResponse.json({ error: 'Geen organisatie' }, { status: 403 });

    const { data } = await supabase
        .from('finance_copilot_daily_summary')
        .select('date,summary_md,chips_json,generated_at')
        .eq('organization_id', membership.organization_id as string)
        .order('date', { ascending: false })
        .limit(1)
        .maybeSingle();

    const summary = data && isVers(String(data.date), amsterdamDag(new Date())) ? data : null;
    return NextResponse.json({ summary });
}
