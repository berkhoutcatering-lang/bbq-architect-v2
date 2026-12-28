import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Wie alleen telt begint geen eigen bedrijf. Komt hij hier voor het eerst, dan kent de inlogpoort
 * hem nog niet. Alleen wie nergens lid is krijgt deze ene vraag; zonder de migratie van de teller
 * bestaat de functie niet en blijft alles zoals het was.
 */
export async function telplekVoor(sb: SupabaseClient, { loading, orgId }: { loading: boolean; orgId: string | null }): Promise<string | null> {
    if (loading || orgId) return null;
    try { return (await sb.rpc('kantoor_tel_org')).data ? '/m/uitpakken' : null; } catch { return null; }
}
