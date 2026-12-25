import { redirect } from 'next/navigation';
import { createServerSupabase } from '@/lib/supabase-server';
import { laadGesprekWeergave } from '@/lib/souschef/gesprekWeergave';
import { amsterdamDatum } from '@/lib/souschef/tijd';
import Gesprek from './Gesprek';

export const dynamic = 'force-dynamic';
/* Ja op een factuur uit de mail laat de bonnenlezer werken: dat duurt soms een minuut. */
export const maxDuration = 120;

/** /kantoor/gesprek — het gesprek met het kantoor, hetzelfde als op de telefoon (/souschef) maar dan binnen BBQ Architect. */
export default async function GesprekPagina() {
    const sb = await createServerSupabase();
    const { data: { user } } = await sb.auth.getUser();
    if (!user) redirect('/login?redirect=/kantoor/gesprek');
    const { data: lid } = await sb.from('organization_members').select('role')
        .eq('user_id', user.id).eq('status', 'active').order('created_at').limit(1).maybeSingle();
    /* Het kantoor is van de eigenaar; personeel heeft het gesprek op /souschef. */
    if (lid?.role !== 'Admin') redirect('/souschef');
    const dag = amsterdamDatum(new Date());
    return <Gesprek key={dag} dag={dag} begin={await laadGesprekWeergave(sb, user.id, dag)} />;
}
