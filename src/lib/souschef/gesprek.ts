// Het gesprek van vandaag: één per persoon per Amsterdamse dag.
import 'server-only';
import type Anthropic from '@anthropic-ai/sdk';
import type { SupabaseClient } from '@supabase/supabase-js';

export interface Gesprek { id: string; berichten: Anthropic.MessageParam[] }

export async function laadGesprek(sb: SupabaseClient, userId: string, dag: string): Promise<Gesprek | null> {
    const { data } = await sb.from('souschef_gesprekken').select('id, berichten').eq('user_id', userId).eq('dag', dag).maybeSingle();
    return data ? { id: data.id as string, berichten: (data.berichten ?? []) as Anthropic.MessageParam[] } : null;
}

export async function zorgVoorGesprek(sb: SupabaseClient, orgId: string, userId: string, dag: string): Promise<Gesprek> {
    const er = await laadGesprek(sb, userId, dag);
    if (er) return er;
    const { data, error } = await sb.from('souschef_gesprekken')
        .upsert({ organization_id: orgId, user_id: userId, dag }, { onConflict: 'user_id,dag', ignoreDuplicates: true })
        .select('id, berichten').maybeSingle();
    if (data) return { id: data.id as string, berichten: (data.berichten ?? []) as Anthropic.MessageParam[] };
    const opnieuw = await laadGesprek(sb, userId, dag);
    if (opnieuw) return opnieuw;
    throw new Error(error?.message ?? 'Gesprek kon niet worden aangemaakt.');
}

/** Alleen aanvullen: wat er stond blijft staan, het nieuwe komt erachter. */
export async function bewaarGesprek(sb: SupabaseClient, id: string, berichten: Anthropic.MessageParam[]): Promise<void> {
    const { error } = await sb.from('souschef_gesprekken').update({ berichten, updated_at: new Date().toISOString() }).eq('id', id);
    if (error) throw new Error(error.message);
}
