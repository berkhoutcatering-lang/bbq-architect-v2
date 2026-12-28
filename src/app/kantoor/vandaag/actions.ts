'use server';

/**
 * De schakelaar voor onbekende mail, los van de andere proefstanden. Alleen de
 * eigenaar. Aan betekent: hij krijgt per nieuwe afzender één vraag. Er wordt
 * niets verstuurd en niets geboekt.
 */
import { revalidatePath } from 'next/cache';
import { zetOnbekendeMailOp } from '@/lib/kantoor/schaduw';
import { kantoorOrg } from '@/lib/onderhoud/server';
import { createServerSupabase, createServiceSupabase } from '@/lib/supabase-server';

export async function zetOnbekendeMail(aan: boolean): Promise<string | null> {
    if (typeof aan !== 'boolean') return 'Dit klopt niet. Ververs het scherm.';
    const sb = await createServerSupabase();
    const { data: { user } } = await sb.auth.getUser();
    if (!user) return 'Je bent niet meer ingelogd.';
    const { data: lid } = await sb.from('organization_members').select('organization_id, role').eq('user_id', user.id).eq('status', 'active').order('created_at').limit(1).maybeSingle();
    const svc = createServiceSupabase();
    /* De schakelaar geldt voor het hele kantoor, dus alleen de eigenaar daarvan mag eraan. */
    if (lid?.role !== 'Admin' || lid.organization_id !== await kantoorOrg(svc)) return 'Alleen de eigenaar kan dit aan- of uitzetten.';
    try {
        await zetOnbekendeMailOp(svc, aan ? 'echt' : 'schaduw');
    } catch (e) {
        console.error('[onbekende mail]', e instanceof Error ? e.message : e);
        return 'Dat lukte niet. Er is niets veranderd.';
    }
    revalidatePath('/kantoor/vandaag');
    return null;
}
