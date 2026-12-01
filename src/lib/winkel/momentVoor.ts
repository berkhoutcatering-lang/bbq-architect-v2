/**
 * Het afhaalmoment van een groep op een dag, voor een bestelling die niet via
 * de momenten van de website loopt (Bestelling invoeren, de afhaaltas van de
 * site). Verhuisd uit src/app/verkoop/webshop/invoeren.ts, ongewijzigd.
 */
import 'server-only';
import type { createServiceSupabase } from '@/lib/supabase-server';

type Sb = ReturnType<typeof createServiceSupabase>;

/**
 * Het moment van een groep op een dag. Een vaste afhaaldag (Kerst) wordt nooit
 * aangemaakt — de website zou hem dan aanbieden — alleen gevonden; ontbreekt
 * hij, dan antwoordt deze functie null en gaat de regel naar op-maat. Een
 * op-maat-moment wordt gevonden of aangemaakt, met de tijd als die er is.
 */
export async function momentVoor(sb: Sb, orgId: string, groep: string, datum: string, tijd: string | null, vasteDag: boolean): Promise<string | null> {
    if (vasteDag) {
        const { data } = await sb.from('winkel_momenten').select('id').eq('organization_id', orgId).eq('groep', groep).eq('datum', datum).eq('actief', true).is('van', null).limit(1).maybeSingle();
        return (data?.id as string | undefined) ?? null;
    }
    let q = sb.from('winkel_momenten').select('id, actief').eq('organization_id', orgId).eq('groep', groep).eq('datum', datum);
    q = tijd ? q.eq('van', `${tijd}:00`) : q.is('van', null);
    const { data: bestaand } = await q.limit(1).maybeSingle();
    if (bestaand) {
        if (!bestaand.actief) await sb.from('winkel_momenten').update({ actief: true }).eq('id', bestaand.id);
        return bestaand.id as string;
    }
    const { data, error } = await sb.from('winkel_momenten')
        .insert({ organization_id: orgId, groep, datum, van: tijd ? `${tijd}:00` : null, tot: null, capaciteit: null, actief: true })
        .select('id').single();
    if (error || !data) throw new Error(`Afhaalmoment aanmaken mislukt: ${error?.message ?? 'onbekend'}`);
    return data.id as string;
}
