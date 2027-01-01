import 'server-only';

import { z } from 'zod';
import { createServiceSupabase } from '@/lib/supabase-server';
import { adres, doel, instelling, token, tokenHash } from './ontvangst';

const voornemen = z.object({
    inschrijving:z.uuid(), email:adres, doel, afmeldToken:token, versie:z.literal(3),
}).strict();

/**
 * Opnieuw uitvoeren bij iedere poging, direct vóór eventuele overdracht.
 * Geen cache, geen lijst met ontvangers en geen verzending. Ook een positieve
 * uitkomst vervangt geen campagnegoedkeuring of blokkade bij de maildienst.
 */
export async function controleerVlakVoor(verwachtDoel: 'afhaalmoment' | 'specials', invoer: unknown): Promise<boolean> {
    const org = instelling()?.org;
    const r = voornemen.safeParse(invoer);
    if (!r.success || r.data.doel !== verwachtDoel || !org) return false;
    try {
        const { inschrijving, email, doel, afmeldToken, versie } = r.data;
        const {data,error} = await createServiceSupabase().rpc('mail_mag_verzenden',{
            p_org:org, p_inschrijving:inschrijving, p_doel:doel, p_email:email,
            p_token_hash:tokenHash(afmeldToken), p_versie:versie,
        }).abortSignal(AbortSignal.timeout(4500));
        return !error && data === true;
    } catch { return false; }
}
