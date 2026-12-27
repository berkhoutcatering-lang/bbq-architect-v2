/**
 * Wie mag hier tellen? Eén plek voor het hele uitpakken.
 *
 *  - Een lid leest met zijn eigen inlog. De database bepaalt wat hij ziet.
 *  - Een teller is geen lid: hij staat alleen in kantoor_rechten en hoort zelf geen tabel te
 *    kunnen lezen. Of dat op live zo is, zegt supabase/checks/verify_teller_leest_niets.sql.
 *    De server leest voor hem (`lees`), ALTIJD met organization_id erbij en nooit een prijs.
 *    Schrijven gaat via kantoor_tel_zet; de database controleert daar alles nog eens.
 *
 * Staat de migratie van de teller nog niet live, dan bestaat kantoor_tel_org niet. Wie geen
 * lid is komt er dan niet in, zoals altijd.
 */
import type { SupabaseClient, User } from '@supabase/supabase-js';
import { createServerSupabase, createServiceSupabase } from '@/lib/supabase-server';

export interface TelSessie {
    /** De eigen inlog. */
    supabase: SupabaseClient;
    /** Om mee te lezen. Bij een teller de server: zet er altijd organization_id bij. */
    lees: SupabaseClient;
    user: User;
    orgId: string;
    eigenaar: boolean;
    magTellen: boolean;
    alleenTellen: boolean;
}

export async function telSessie(): Promise<TelSessie | null> {
    const supabase = await createServerSupabase();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return null;
    const { data: lid, error } = await supabase.from('organization_members').select('organization_id, role')
        .eq('user_id', user.id).eq('status', 'active').limit(1).maybeSingle();
    if (error) return null;
    if (lid?.organization_id) {
        const orgId = lid.organization_id as string;
        const eigenaar = lid.role === 'Admin';
        const magTellen = eigenaar || (await supabase.rpc('kantoor_mag_tellen', { p_org: orgId })).data === true;
        return { supabase, lees: supabase, user, orgId, eigenaar, magTellen, alleenTellen: false };
    }
    const { data: orgId } = await supabase.rpc('kantoor_tel_org');
    if (typeof orgId !== 'string' || !orgId) return null;
    return { supabase, lees: createServiceSupabase(), user, orgId, eigenaar: false, magTellen: true, alleenTellen: true };
}

export const NIET_TELLEN = 'Je mag deze levering niet tellen. Vraag het aan de eigenaar.';
export const TERUGGEDRAAID = 'Deze telling is teruggedraaid.';

export interface Kop { status: string; ketting_id: string | null; dossier_id: string | null }

/** Waarom deze levering hier niet verder gaat, of null. Terugdraaien haalt de ketting eraf, dus dat eerst. */
export function kopFout(s: TelSessie, kop: Kop | null | undefined): string | null {
    if (kop?.status === 'verworpen' && (kop.dossier_id || kop.ketting_id)) return TERUGGEDRAAID;
    if (!kop?.ketting_id || (s.alleenTellen && !kop.dossier_id)) return 'Deze levering is niet gevonden.';
    return kop.status === 'concept' ? null : 'Deze levering is al geboekt.';
}

/** Alleen een foto die bij het tellen is gemaakt krijgt een link. In dezelfde opslag staan ook andere foto's. */
export const isTelfoto = (s: TelSessie, pad: string) => pad.startsWith(`${s.orgId}/kantoor/`);
