/**
 * Speedy System — het dagplan van vandaag en morgen, voor Vandaag en het
 * keukenscherm. Vraagt alleen op wat getoond wordt: de planregels van twee
 * dagen en de producten en grondstoffen die daarin voorkomen.
 *
 * Werkt met de browser-client (Vandaag) en de server-client (keukenscherm).
 * Geeft null als er niets gepland staat of als het laden niet lukt: dan
 * blijft het blok weg in plaats van dat er een verzonnen nul staat.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { dagOverzicht, type DagOverzicht, type Product } from './rekenen';

type PlanRij = { id: string; datum: string; product_id: string; stuks: number; gemaakt: number };
type ProductRij = Pick<Product, 'id' | 'naam' | 'tak' | 'grondstof_id' | 'gram_rauw'>;

export async function laadSpeedyDag(supabase: SupabaseClient, orgId: string, vandaag: string, morgen: string): Promise<DagOverzicht | null> {
    const plan = await supabase.from('speedy_plan').select('id, datum, product_id, stuks, gemaakt')
        .eq('organization_id', orgId).in('datum', [vandaag, morgen]).gt('stuks', 0).limit(400);
    const regels = (plan.data ?? []) as PlanRij[];
    if (plan.error || regels.length === 0) return null;

    const productIds = [...new Set(regels.map((r) => r.product_id))];
    const producten = await supabase.from('speedy_producten').select('id, naam, tak, grondstof_id, gram_rauw')
        .eq('organization_id', orgId).in('id', productIds);
    if (producten.error) return null;
    const P = new Map(((producten.data ?? []) as ProductRij[]).map((p) => [p.id, p]));

    const grondstofIds = [...new Set([...P.values()].map((p) => p.grondstof_id).filter((id): id is string => !!id))];
    const grondstoffen = grondstofIds.length > 0
        ? await supabase.from('speedy_grondstoffen').select('id, naam').eq('organization_id', orgId).in('id', grondstofIds)
        : { data: [] as { id: string; naam: string }[], error: null };
    const G = new Map(((grondstoffen.data ?? []) as { id: string; naam: string }[]).map((g) => [g.id, g]));

    const o = dagOverzicht(regels, P, G, vandaag, morgen);
    return o.maken.length === 0 && o.uitVriezer.length === 0 ? null : o;
}
