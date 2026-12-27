import type { SupabaseClient } from '@supabase/supabase-js';
import type { Dicht } from '@/lib/bonnenNakijken';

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
