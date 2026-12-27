/**
 * Wie mag het kantoor zien: een ingelogde gebruiker met een actieve
 * organisatie. Lezen gebeurt daarna met de service-rol, altijd gefilterd op
 * die organisatie (de kantoortabellen hebben geen policies).
 */
import { redirect } from 'next/navigation';
import { createServerSupabase, createServiceSupabase } from '@/lib/supabase-server';
import { laadBronnen } from '@/lib/kantoor/hotel/bronnen';
import { voorbeeldBronnen } from '@/lib/kantoor/hotel/voorbeeld';
import { bouwStand, type HotelStand } from '@/lib/kantoor/hotel/stand';
import { voornaamVan } from '@/lib/kantoor/hotel/naam';

export async function hotelStand(terug: string, voorbeeld: boolean): Promise<HotelStand> {
    const sb = await createServerSupabase();
    const { data: { user } } = await sb.auth.getUser();
    if (!user) redirect(`/login?redirect=${encodeURIComponent(terug)}`);
    const { data: lid } = await sb.from('organization_members').select('organization_id')
        .eq('user_id', user.id).eq('status', 'active').order('created_at').limit(1).maybeSingle();
    const orgId = lid?.organization_id as string | undefined;
    if (!orgId) redirect('/');
    if (voorbeeld) return bouwStand(voorbeeldBronnen());
    return bouwStand(await laadBronnen(createServiceSupabase(), orgId, new Date(), user.id));
}

/** Voor het beginscherm op de pc: dezelfde stand, zonder doorsturen. Alleen de eigenaar (er staan facturen op); anders null. */
export async function standVoorScherm(): Promise<{ stand: HotelStand; voornaam: string | null } | null> {
    const sb = await createServerSupabase();
    const { data: { user } } = await sb.auth.getUser();
    if (!user) return null;
    const { data: lid } = await sb.from('organization_members').select('organization_id, role')
        .eq('user_id', user.id).eq('status', 'active').order('created_at').limit(1).maybeSingle();
    const orgId = lid?.organization_id as string | undefined;
    if (!orgId || lid?.role !== 'Admin') return null;
    const svc = createServiceSupabase();
    const [bronnen, profiel] = await Promise.all([
        laadBronnen(svc, orgId, new Date(), user.id),
        svc.from('profiles').select('naam').eq('user_id', user.id).eq('organization_id', orgId).limit(1).maybeSingle(),
    ]);
    return { stand: bouwStand(bronnen), voornaam: voornaamVan(profiel.data?.naam ?? user.user_metadata?.name) };
}
