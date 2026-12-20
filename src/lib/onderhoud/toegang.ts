/**
 * Wie mag het onderhoud zien en bedienen? Alleen een Admin van de organisatie
 * van het kantoor (Mathijs). Het logboek en de meldingen gaan over de hele app.
 */
import 'server-only';
import { createServerSupabase, createServiceSupabase } from '@/lib/supabase-server';
import { kantoorOrg } from './server';

export async function onderhoudGebruiker(): Promise<{ id: string } | null> {
    const { data: { user } } = await (await createServerSupabase()).auth.getUser();
    if (!user) return null;
    const svc = createServiceSupabase();
    const org = await kantoorOrg(svc);
    if (!org) return null;
    const { data } = await svc.from('organization_members').select('role').eq('user_id', user.id)
        .eq('organization_id', org).eq('status', 'active').maybeSingle();
    return (data as { role?: string } | null)?.role === 'Admin' ? { id: user.id } : null;
}
