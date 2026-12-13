/**
 * Speedy System — alles in één keer laden (RLS houdt het binnen de organisatie).
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Bouwsteen, Grondstof, Product } from './rekenen';

export interface PlanRij { id: string; datum: string; product_id: string; stuks: number; gemaakt: number }

export interface SpeedyData {
    grondstoffen: Grondstof[];
    bouwstenen: Bouwsteen[];
    producten: Product[];
    plan: PlanRij[];
    /** De tabellen bestaan nog niet (migratie 20261213120000 niet gedraaid). */
    ontbreekt: boolean;
}

export async function laadSpeedy(supabase: SupabaseClient, planVan: string, planTot: string): Promise<SpeedyData> {
    const [g, b, p, pb, pl] = await Promise.all([
        supabase.from('speedy_grondstoffen').select('id, naam, leverancier, prijs_per_kg_cents, prijs_datum, notitie, actief').order('naam'),
        supabase.from('speedy_bouwstenen').select('id, naam, soort, kosten_per_stuk_cents, herkomst, notitie, actief').order('soort').order('naam'),
        supabase.from('speedy_producten').select('id, naam, tak, status, grondstof_id, gram_rauw, verpakking_cents, prijs_incl_cents, btw_pct, seconden_per_stuk, thuis_bereiden, notitie, bron').order('naam'),
        supabase.from('speedy_product_bouwstenen').select('product_id, bouwsteen_id, aantal'),
        supabase.from('speedy_plan').select('id, datum, product_id, stuks, gemaakt').gte('datum', planVan).lte('datum', planTot),
    ]);
    const ontbreekt = [g, b, p, pb, pl].some((r) => r.error?.code === '42P01' || r.error?.code === 'PGRST205');
    const links = new Map<string, { bouwsteen_id: string; aantal: number }[]>();
    for (const r of (pb.data ?? []) as { product_id: string; bouwsteen_id: string; aantal: number | string }[]) {
        const lijst = links.get(r.product_id) ?? [];
        lijst.push({ bouwsteen_id: r.bouwsteen_id, aantal: Number(r.aantal) });
        links.set(r.product_id, lijst);
    }
    return {
        grondstoffen: (g.data ?? []) as Grondstof[],
        bouwstenen: (b.data ?? []) as Bouwsteen[],
        producten: ((p.data ?? []) as (Omit<Product, 'bouwstenen' | 'btw_pct'> & { btw_pct: number | string })[]).map((r) => ({
            ...r, btw_pct: Number(r.btw_pct), bouwstenen: links.get(r.id) ?? [],
        })),
        plan: (pl.data ?? []) as PlanRij[],
        ontbreekt,
    };
}
