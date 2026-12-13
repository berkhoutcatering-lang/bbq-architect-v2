/**
 * Speedy System — alles in één keer laden (RLS houdt het binnen de organisatie).
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { telVerkocht, type Bouwsteen, type Grondstof, type Product } from './rekenen';
import { TOONBANK_GROEP } from './toonbank';

export interface PlanRij { id: string; datum: string; product_id: string; stuks: number; gemaakt: number }

/** Een artikel op de Toonbank, zoals Speedy het nodig heeft: om te koppelen en om de prijs naast te leggen. */
export interface ToonbankArtikel { id: string; naam: string; prijs_cents: number | null; actief: boolean; opToonbank: boolean }

export interface SpeedyData {
    grondstoffen: Grondstof[];
    bouwstenen: Bouwsteen[];
    producten: Product[];
    plan: PlanRij[];
    /** Per-stuk-artikelen in de groep Vers vlees, plus alles wat al gekoppeld is. */
    artikelen: ToonbankArtikel[];
    /** Verkochte stuks per artikel-id sinds `verkochtVanaf` (bonnen van de Toonbank). */
    verkocht: Record<string, number>;
    /** Eerste bedrijfsdag van de verkooptelling; null = niet geladen. */
    verkochtVanaf: string | null;
    /** De tabellen bestaan nog niet (migratie 20261213120000 niet gedraaid). */
    ontbreekt: boolean;
}

interface ArtikelRij { id: string; naam: string; prijs_cents: number | null; actief: boolean; kanalen: string[] | null }

/**
 * @param verkochtVanaf  Vanaf welke bedrijfsdag de verkochte stuks tellen (JJJJ-MM-DD).
 *                       Weggelaten = geen Toonbank-gegevens laden (de souschef heeft ze niet nodig).
 */
export async function laadSpeedy(supabase: SupabaseClient, planVan: string, planTot: string, verkochtVanaf?: string): Promise<SpeedyData> {
    const [g, b, p, pb, pl] = await Promise.all([
        supabase.from('speedy_grondstoffen').select('id, naam, leverancier, prijs_per_kg_cents, prijs_datum, notitie, actief').order('naam'),
        supabase.from('speedy_bouwstenen').select('id, naam, soort, kosten_per_stuk_cents, herkomst, notitie, actief').order('soort').order('naam'),
        supabase.from('speedy_producten').select('id, naam, tak, status, grondstof_id, gram_rauw, verpakking_cents, prijs_incl_cents, btw_pct, seconden_per_stuk, thuis_bereiden, notitie, bron, artikel_id').order('naam'),
        supabase.from('speedy_product_bouwstenen').select('product_id, bouwsteen_id, aantal'),
        supabase.from('speedy_plan').select('id, datum, product_id, stuks, gemaakt').gte('datum', planVan).lte('datum', planTot),
    ]);
    const ontbreekt = [g, b, p, pb, pl].some((r) => r.error?.code === '42P01' || r.error?.code === 'PGRST205');
    for (const [naam, r] of Object.entries({ grondstoffen: g, bouwstenen: b, producten: p, koppelingen: pb, plan: pl })) {
        if (r.error && !ontbreekt) console.error(`[speedy] ${naam} laden mislukt:`, r.error.message);
    }
    const links = new Map<string, { bouwsteen_id: string; aantal: number }[]>();
    for (const r of (pb.data ?? []) as { product_id: string; bouwsteen_id: string; aantal: number | string }[]) {
        const lijst = links.get(r.product_id) ?? [];
        lijst.push({ bouwsteen_id: r.bouwsteen_id, aantal: Number(r.aantal) });
        links.set(r.product_id, lijst);
    }
    const producten = ((p.data ?? []) as (Omit<Product, 'bouwstenen' | 'btw_pct'> & { btw_pct: number | string })[]).map((r) => ({
        ...r, btw_pct: Number(r.btw_pct), artikel_id: r.artikel_id ?? null, bouwstenen: links.get(r.id) ?? [],
    }));

    let artikelen: ToonbankArtikel[] = [];
    let verkocht: Record<string, number> = {};
    if (verkochtVanaf && !ontbreekt) {
        const gekoppeld = [...new Set(producten.map((r) => r.artikel_id).filter((id): id is string => !!id))];
        const kolommen = 'id, naam, prijs_cents, actief, kanalen';
        const [groep, eigen, regels] = await Promise.all([
            supabase.from('winkel_artikelen').select(kolommen).eq('verkoop_per', 'stuk').eq('toonbank_groep', TOONBANK_GROEP).order('naam').limit(500),
            gekoppeld.length > 0
                ? supabase.from('winkel_artikelen').select(kolommen).in('id', gekoppeld)
                : Promise.resolve({ data: [] as ArtikelRij[], error: null }),
            gekoppeld.length > 0
                ? supabase.from('toonbank_bon_regels')
                    .select('artikel_id, aantal, toonbank_bonnen!inner(bedrijfsdag, status)')
                    .eq('soort', 'verkoop')
                    .in('artikel_id', gekoppeld)
                    .eq('toonbank_bonnen.status', 'afgerond')
                    .gte('toonbank_bonnen.bedrijfsdag', verkochtVanaf)
                    .limit(20000)
                : Promise.resolve({ data: [] as { artikel_id: string | null; aantal: number | string | null }[], error: null }),
        ]);
        if (groep.error) console.error('[speedy] toonbank-artikelen laden mislukt:', groep.error.message);
        if (regels.error) console.error('[speedy] verkochte stuks laden mislukt:', regels.error.message);
        const samen = new Map<string, ToonbankArtikel>();
        for (const a of [...((groep.data ?? []) as ArtikelRij[]), ...((eigen.data ?? []) as ArtikelRij[])]) {
            samen.set(a.id, { id: a.id, naam: a.naam, prijs_cents: a.prijs_cents == null ? null : Number(a.prijs_cents), actief: !!a.actief, opToonbank: (a.kanalen ?? []).includes('toonbank') });
        }
        artikelen = [...samen.values()].sort((x, y) => x.naam.localeCompare(y.naam, 'nl'));
        verkocht = Object.fromEntries(telVerkocht((regels.data ?? []) as { artikel_id: string | null; aantal: number | string | null }[]));
    }

    return {
        grondstoffen: (g.data ?? []) as Grondstof[],
        bouwstenen: (b.data ?? []) as Bouwsteen[],
        producten,
        plan: (pl.data ?? []) as PlanRij[],
        artikelen,
        verkocht,
        verkochtVanaf: verkochtVanaf ?? null,
        ontbreekt,
    };
}
