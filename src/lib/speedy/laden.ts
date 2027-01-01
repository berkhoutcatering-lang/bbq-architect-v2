/**
 * Speedy System — alles in één keer laden (RLS houdt het binnen de organisatie).
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { kiloprijsLeverancier, regelsVan, telVerkocht, type Bouwsteen, type Grondstof, type LeverancierProduct, type Product, type Regels, type Tak } from './rekenen';
import { controleerArtikel, type Controle, type Vak, type Winkelstuk } from './dagcontrole';
import { TOONBANK_GROEP } from './toonbank';

export interface PlanRij { id: string; datum: string; product_id: string; stuks: number; gemaakt: number }

/** Een artikel op de Toonbank, zoals Speedy het nodig heeft: om te koppelen en om de prijs naast te leggen. */
export interface ToonbankArtikel { id: string; naam: string; prijs_cents: number | null; actief: boolean; opToonbank: boolean }

/** Het leveranciersproduct achter een grondstof, met de kiloprijs die er nu bij de leverancier staat. */
export interface LeverancierKoppeling {
    id: number;
    naam: string;
    leverancier: string | null;
    /** Centen per kilo, ex btw; null = er is geen kiloprijs uit te halen. */
    kiloprijs_cents: number | null;
    /** Wanneer de leverancierscatalogus deze prijs voor het laatst bijwerkte. */
    bijgewerkt: string | null;
}

export const LEVERANCIER_KOLOMMEN = 'id, name, supplier_id, price_cents, unit, package_size, package_unit, total_base_quantity, base_unit, last_updated_at';
export type LeverancierRij = LeverancierProduct & { id: number; name: string; supplier_id: number | null; last_updated_at: string | null };

export function naarKoppeling(r: LeverancierRij, leverancier: string | null): LeverancierKoppeling {
    return { id: Number(r.id), naam: r.name, leverancier, kiloprijs_cents: kiloprijsLeverancier(r), bijgewerkt: r.last_updated_at ?? null };
}

/** De rij uit speedy_instellingen → het uurloon en de marges waarmee gerekend wordt. Geen rij = de standaard. */
export function regelsUitRij(rij: Record<string, unknown> | null | undefined): Regels {
    if (!rij) return regelsVan(null);
    const marge: Partial<Record<Tak, unknown>> = {
        basis: rij.min_marge_basis_pct, plus: rij.min_marge_plus_pct, smoker: rij.min_marge_smoker_pct, inkoop: rij.min_marge_inkoop_pct,
    };
    return regelsVan({ uurloon_cents: rij.uurloon_cents, min_marge_pct: marge });
}

export const INSTELLING_KOLOMMEN = 'uurloon_cents, min_marge_basis_pct, min_marge_plus_pct, min_marge_smoker_pct, min_marge_inkoop_pct';

export interface SpeedyData {
    grondstoffen: Grondstof[];
    bouwstenen: Bouwsteen[];
    producten: Product[];
    plan: PlanRij[];
    /** Per-stuk-artikelen in de groep Vers vlees, plus alles wat al gekoppeld is. */
    artikelen: ToonbankArtikel[];
    /** Alleen samenvattingen voor het dagplan. null = niet betrouwbaar gelezen. */
    dagcontrole?: Record<string, Controle> | null;
    planOnvolledig?: boolean;
    /** Verkochte stuks per artikel-id sinds `verkochtVanaf` (bonnen van de Toonbank). */
    verkocht: Record<string, number>;
    /** Eerste bedrijfsdag van de verkooptelling; null = niet geladen. */
    verkochtVanaf: string | null;
    /** Uurloon en minimale marge per tak van deze organisatie (of de standaard). */
    regels: Regels;
    /** Per gekoppeld leveranciersproduct (sleutel = id) wat er nu bij de leverancier staat. */
    leverancier: Record<string, LeverancierKoppeling>;
    /** De tabellen bestaan nog niet (migratie 20261213120000 niet gedraaid). */
    ontbreekt: boolean;
}

interface ArtikelRij { id: string; naam: string; prijs_cents: number | null; actief: boolean; kanalen: string[] | null; verkoop_per: string | null }

/**
 * @param verkochtVanaf  Vanaf welke bedrijfsdag de verkochte stuks tellen (JJJJ-MM-DD).
 *                       Weggelaten = geen Toonbank-gegevens laden (de souschef heeft ze niet nodig).
 */
export async function laadSpeedy(supabase: SupabaseClient, planVan: string, planTot: string, verkochtVanaf?: string): Promise<SpeedyData> {
    const [g, b, p, pb, pl, inst] = await Promise.all([
        supabase.from('speedy_grondstoffen').select('id, naam, leverancier, prijs_per_kg_cents, prijs_datum, notitie, actief, supplier_product_id').order('naam'),
        supabase.from('speedy_bouwstenen').select('id, naam, soort, kosten_per_stuk_cents, herkomst, notitie, actief').order('soort').order('naam'),
        supabase.from('speedy_producten').select('id, naam, tak, status, grondstof_id, gram_rauw, verpakking_cents, prijs_incl_cents, btw_pct, seconden_per_stuk, thuis_bereiden, notitie, bron, artikel_id').order('naam'),
        supabase.from('speedy_product_bouwstenen').select('product_id, bouwsteen_id, aantal'),
        supabase.from('speedy_plan').select('id, datum, product_id, stuks, gemaakt').gte('datum', planVan).lte('datum', planTot),
        supabase.from('speedy_instellingen').select(INSTELLING_KOLOMMEN).limit(1).maybeSingle(),
    ]);
    /* Zonder instellingen (of zonder die tabel) geldt de standaard; dat is geen fout. */
    if (inst.error && inst.error.code !== '42P01' && inst.error.code !== 'PGRST205') console.error('[speedy] instellingen laden mislukt:', inst.error.message);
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

    const grondstoffen = ((g.data ?? []) as (Omit<Grondstof, 'supplier_product_id'> & { supplier_product_id: number | string | null })[])
        .map((r) => ({ ...r, supplier_product_id: r.supplier_product_id == null ? null : Number(r.supplier_product_id) }));
    const leverancier = await laadKoppelingen(supabase, grondstoffen.map((r) => r.supplier_product_id).filter((id): id is number => id != null));

    let dagcontrole: Record<string, Controle> | null = null;
    let artikelen: ToonbankArtikel[] = [];
    let verkocht: Record<string, number> = {};
    if (verkochtVanaf && !ontbreekt) {
        const gekoppeld = [...new Set(producten.map((r) => r.artikel_id).filter((id): id is string => !!id))];
        const kolommen = 'id, naam, prijs_cents, actief, kanalen, verkoop_per';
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
        if (gekoppeld.length && !eigen.error) {
            const eigenArtikelen = (eigen.data ?? []) as ArtikelRij[];
            dagcontrole = await leesDagcontrole(supabase, eigenArtikelen.map(a => ({
                ...samen.get(a.id)!, verkoop_per: a.verkoop_per,
            })));
        }
        artikelen = [...samen.values()].sort((x, y) => x.naam.localeCompare(y.naam, 'nl'));
        verkocht = Object.fromEntries(telVerkocht((regels.data ?? []) as { artikel_id: string | null; aantal: number | string | null }[]));
    }

    return {
        grondstoffen,
        bouwstenen: (b.data ?? []) as Bouwsteen[],
        producten,
        plan: (pl.data ?? []) as PlanRij[],
        artikelen,
        dagcontrole,
        planOnvolledig: Boolean(pl.error || p.error),
        verkocht,
        verkochtVanaf: verkochtVanaf ?? null,
        regels: regelsUitRij(inst.error ? null : (inst.data as Record<string, unknown> | null)),
        leverancier,
        ontbreekt,
    };
}

/** De leveranciersproducten bij een rij id's, met de naam van de leverancier erbij. */
export async function laadKoppelingen(supabase: SupabaseClient, ids: number[], orgId?: string): Promise<Record<string, LeverancierKoppeling>> {
    const uniek = [...new Set(ids)];
    if (uniek.length === 0) return {};
    let q = supabase.from('supplier_products').select(LEVERANCIER_KOLOMMEN).in('id', uniek);
    if (orgId) q = q.eq('organization_id', orgId);
    const { data, error } = await q;
    if (error) { console.error('[speedy] leveranciersproducten laden mislukt:', error.message); return {}; }
    const rijen = (data ?? []) as unknown as LeverancierRij[];
    const namen = await leveranciersNamen(supabase, rijen.map((r) => r.supplier_id), orgId);
    return Object.fromEntries(rijen.map((r) => [String(r.id), naarKoppeling(r, r.supplier_id == null ? null : namen.get(Number(r.supplier_id)) ?? null)]));
}

export async function leveranciersNamen(supabase: SupabaseClient, ids: (number | null)[], orgId?: string): Promise<Map<number, string>> {
    const uniek = [...new Set(ids.filter((id): id is number => id != null).map(Number))];
    if (uniek.length === 0) return new Map();
    let q = supabase.from('leveranciers').select('id, naam').in('id', uniek);
    if (orgId) q = q.eq('organization_id', orgId);
    const { data } = await q;
    return new Map(((data ?? []) as { id: number; naam: string | null }[]).map((l) => [Number(l.id), l.naam ?? '']));
}

/** Zelfde ingelogde sessie en RLS als de rest van Speedy. Geen codes mee naar de browser.
 * Bij een onvolledige respons ook geen goedkeuring uit een afgekapt aantal vakken. */
async function leesDagcontrole(sb: SupabaseClient, artikelen: (ToonbankArtikel & { verkoop_per: string | null })[]): Promise<Record<string, Controle> | null> {
    if (!artikelen.length) return null;
    try {
        const vakken = await sb.from('winkel_artikel_slots')
            .select('artikel_id, standaard_product_id, hoeveelheid, eenheid', { count: 'exact' })
            .in('artikel_id', artikelen.map(a => a.id));
        if (vakken.error || !vakken.data || vakken.count !== vakken.data.length) return null;
        const regels = vakken.data as Vak[];
        const ids = [...new Set(regels.map(r => r.standaard_product_id).filter((id): id is string => !!id))];
        const producten = new Map<string, Winkelstuk>();
        if (ids.length) {
            const bron = await sb.from('winkel_producten')
                .select('id, actief, eenheid, winkelprijs_incl_cents, binnen_per_sticker, ean, prijscode_nr')
                .in('id', ids);
            if (bron.error || !bron.data) return null;
            for (const p of bron.data as Winkelstuk[]) producten.set(p.id, p);
        }
        return Object.fromEntries(artikelen.map(a => [a.id, controleerArtikel(a, regels, producten)]));
    } catch {
        // De dagplanning moet beschikbaar blijven als alleen de extra controle mislukt.
        return null;
    }
}
