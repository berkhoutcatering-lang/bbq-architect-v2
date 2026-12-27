import type { SupabaseClient } from '@supabase/supabase-js';
import { blijftStaan, kwartaalVan, type Dicht } from '@/lib/bonnenNakijken';

/** Welke maanden en kwartalen zijn dicht? `null` = niet te lezen; behandel dat nooit als "alles is open". */
export async function leesDicht(sb: SupabaseClient, orgId: string): Promise<Dicht | null> {
    const [m, k] = await Promise.all([
        sb.from('maand_afsluitingen').select('jaar, maand').eq('organization_id', orgId).limit(1000),
        sb.from('btw_aangiftes').select('jaar, kwartaal').eq('organization_id', orgId).limit(1000),
    ]);
    if (m.error || k.error) return null;
    return {
        maanden: (m.data ?? []).map((r) => `${r.jaar}-${String(r.maand).padStart(2, '0')}`),
        kwartalen: (k.data ?? []).map((r) => `${r.jaar}-${r.kwartaal}`),
    };
}

/** Mag deze bon nog veranderen? Een bevestigde bon in een dichte periode telt al mee en blijft zoals hij is. `null` = ja. */
export async function waaromVast(sb: SupabaseClient, orgId: string, bon: { datum: string | null; voorbelasting_bevestigd: boolean | null }): Promise<{ soort: 'kwartaal' | 'maand' | 'onbekend'; status: 409 | 503; fout: string } | null> {
    if (!bon.voorbelasting_bevestigd) return null;
    const dicht = await leesDicht(sb, orgId);
    if (!dicht) return { soort: 'onbekend', status: 503, fout: 'Het is niet te zien welke maanden al dicht zijn. Er is niets veranderd; probeer het zo nog eens.' };
    const fout = blijftStaan(bon.datum, dicht);
    return fout ? { soort: dicht.kwartalen.includes(kwartaalVan(bon.datum)) ? 'kwartaal' : 'maand', status: 409, fout } : null;
}

export const ALLEEN_EIGENAAR = 'Deze bon is al nagekeken voor de btw. Alleen de eigenaar kan hem nog veranderen.';

/** Mag wie nu ingelogd is deze bon wissen of vervangen? Naast een dichte periode telt ook wie het is: wat de eigenaar bevestigde, verandert alleen hij nog.
 *  De ochtendronde is niet ingelogd en geldt dus niet als eigenaar. `null` = ja. */
export async function waaromNietVoorHem(sb: SupabaseClient, orgId: string, bon: { datum: string | null; voorbelasting_bevestigd: boolean | null }): Promise<{ soort: 'kwartaal' | 'maand' | 'onbekend' | 'eigenaar'; status: 403 | 409 | 503; fout: string } | null> {
    if (!bon.voorbelasting_bevestigd) return null;
    const vast = await waaromVast(sb, orgId, bon);
    if (vast) return vast;
    const { data: { user } } = await sb.auth.getUser();
    const { data: lid, error } = user ? await sb.from('organization_members').select('role').eq('user_id', user.id).eq('organization_id', orgId).eq('status', 'active').limit(1).maybeSingle() : { data: null, error: null };
    if (error) return { soort: 'onbekend', status: 503, fout: 'Het is niet te zien of jij de eigenaar bent. Er is niets veranderd; probeer het zo nog eens.' };
    return lid?.role === 'Admin' ? null : { soort: 'eigenaar', status: 403, fout: ALLEEN_EIGENAAR };
}
