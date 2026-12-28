import type { SupabaseClient } from '@supabase/supabase-js';

type Wie = { id: string; email?: string };

/** De platformbeheerder: staat in PLATFORM_ADMIN_EMAILS en hoeft nergens lid te zijn. */
export function isBeheerder(user: Wie): boolean {
    const beheerders = (process.env.PLATFORM_ADMIN_EMAILS || '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean);
    return Boolean(user.email && beheerders.includes(user.email.toLowerCase()));
}

/**
 * Is deze persoon nu lid van een organisatie (of van precies deze)? Een inlog alleen is niet
 * genoeg: ook wie alleen telt, of al weg is, kan inloggen. De platformbeheerder mag ook.
 * Lukt de vraag niet, dan is het antwoord nee.
 */
export async function isActiefLid(sb: SupabaseClient, user: Wie, orgId?: string | null): Promise<boolean> {
    if (isBeheerder(user)) return true;
    const vraag = sb.from('organization_members').select('organization_id').eq('user_id', user.id).eq('status', 'active');
    const { data } = await (orgId ? vraag.eq('organization_id', orgId) : vraag).limit(1).maybeSingle();
    return Boolean(data);
}
