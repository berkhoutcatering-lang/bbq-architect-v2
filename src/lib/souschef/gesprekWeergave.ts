// Het gesprek van vandaag zoals het op het scherm staat, met de stand van de kaartjes.
import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { laadGesprek } from './gesprek';
import { naarWeergave, type VoorstelStatus, type Weergave } from './weergave';

export async function laadGesprekWeergave(sb: SupabaseClient, userId: string, dag: string): Promise<Weergave[]> {
    const gesprek = await laadGesprek(sb, userId, dag);
    if (!gesprek) return [];
    /* Kaartjes van eerder vandaag: hun stand komt uit de database, niet uit het gesprek. */
    const statussen: Record<string, { status: VoorstelStatus; tekst?: string }> = {};
    const { data } = await sb.from('souschef_voorstellen').select('id, status, resultaat, fout').eq('gesprek_id', gesprek.id);
    for (const v of data ?? []) {
        const tekst = v.status === 'uitgevoerd' ? (v.resultaat as { tekst?: string } | null)?.tekst : v.fout ?? undefined;
        statussen[v.id as string] = { status: v.status as VoorstelStatus, ...(tekst ? { tekst } : {}) };
    }
    return naarWeergave(gesprek.berichten, statussen);
}
