import type { SupabaseClient } from '@supabase/supabase-js';
import { alles } from '@/lib/alles';

export interface UsageRow {
    id: number;
    action_type: string;
    model: string | null;
    tokens_input: number;
    tokens_output: number;
    tokens_cache_read: number;
    tokens_cache_creation: number;
    cost_eur_cents: number;
    created_at: string;
}

/** Alle AI-aanroepen, nieuwste eerst. Lukt er iets niet, dan `fout` en geen rijen: een half totaal is een verkeerd totaal. */
export async function laadGebruik(sb: SupabaseClient, orgId: string): Promise<{ rijen: UsageRow[]; plan: string | null; fout: boolean }> {
    try {
        const [gebruik, org] = await Promise.all([
            /* Op id en niet op tijd: een aanroep die er tijdens het lezen bij komt schuift dan geen rijen op. */
            alles<UsageRow>((a, b) => sb.from('ai_usage').select('id, action_type, model, tokens_input, tokens_output, tokens_cache_read, tokens_cache_creation, cost_eur_cents, created_at').eq('organization_id', orgId).order('id').range(a, b)),
            sb.from('organizations').select('plan').eq('id', orgId).maybeSingle(),
        ]);
        if (gebruik.error || org.error) return { rijen: [], plan: null, fout: true };
        return { rijen: gebruik.data.sort((a, b) => b.created_at.localeCompare(a.created_at)), plan: (org.data?.plan as string | undefined) ?? null, fout: false };
    } catch {
        return { rijen: [], plan: null, fout: true };
    }
}
