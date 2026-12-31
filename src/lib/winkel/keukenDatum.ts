/**
 * Over de datum gaat nooit naar de keuken. Bij Datums weet je welk pakje het is; overboeken en een afwijking gaan
 * per product, zonder pakje. Dan kijken we wat er bij de kassa bekend is:
 *   - alles over de datum: niet doen;
 *   - een deel over de datum: het mag, maar je hoort dat je op het pakje moet kijken;
 *   - niet te lezen: niet doen.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { urgentie } from './afdelingen';

export type KeukenDatum = { mag: true; letOp: string | null } | { mag: false; error: string };

export function keukenOordeel(thts: readonly string[], vandaag: string): KeukenDatum {
    const over = thts.filter((t) => urgentie(t, vandaag) === 'over').length;
    if (over === 0) return { mag: true, letOp: null };
    if (over === thts.length) return { mag: false, error: `${over === 1 ? 'Het enige pakje dat bekend is, is' : `Alle ${over} pakjes die bekend zijn, zijn`} over de datum. Dit gaat niet naar de keuken. Klopt dat niet? Tel eerst schoon bij Leveringen.` };
    return { mag: true, letOp: `Kijk op het pakje: ${over} van de ${thts.length} ${over === 1 ? 'is' : 'zijn'} over de datum.` };
}

export async function keukenDatum(sb: SupabaseClient<any, any, any>, orgId: string, productId: string, vandaag: string): Promise<KeukenDatum> {
    const { data, error } = await sb.from('winkel_stuks').select('tht').eq('organization_id', orgId).eq('winkel_product_id', productId).eq('status', 'op_voorraad').limit(1000);
    if (error) return { mag: false, error: 'De datums waren nu niet te lezen. Er is niets geboekt.' };
    return keukenOordeel((data ?? []).map((r) => String(r.tht)), vandaag);
}
