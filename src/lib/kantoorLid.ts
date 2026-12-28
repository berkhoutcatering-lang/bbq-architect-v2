import type { SupabaseClient } from '@supabase/supabase-js';
import { isActiefLid } from '@/lib/actiefLid';
import { kantoorOrg } from '@/lib/onderhoud/server';
import { createServiceSupabase } from '@/lib/supabase-server';

/**
 * Is deze persoon lid van het bedrijf waar het kantoor bij hoort? Voor wat op de sleutels van dat
 * ene bedrijf draait: de studio, de proeven en de agenda in Google. Een lid van een ander bedrijf
 * mag daar niet bij. Weten we niet welk bedrijf het is, dan is het antwoord nee.
 */
export async function isKantoorLid(sb: SupabaseClient, user: { id: string; email?: string }): Promise<boolean> {
    const org = await kantoorOrg(createServiceSupabase());
    return org !== null && isActiefLid(sb, user, org);
}
