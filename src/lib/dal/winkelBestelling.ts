/**
 * De winkelregels voor de bestellijst: per winkelproduct wat er besteld moet
 * worden — afgerond op de besteleenheid. De rekenregels staan in
 * src/lib/winkel/bestellen.ts en src/lib/kantoor/bestellen/voorstel.ts; hier
 * alleen het laden.
 *
 *   minimum   = winkel_producten.drempel, anders het voorstel (5 pakketten)
 *   onderweg  = inkoop_order_lines met winkel_product_id van verstuurde orders
 *   bezet     = besteld (webshop, afhaaltas van de site, zelf ingevoerd) en nog niet ingepakt
 *   voorraad  = de som van het logboek: de Toonbank boekt per bon af
 *   verkoop   = de kassa- en webshopverkopen van vier weken, als er geen minimum is
 *
 * Zelf op de lijst gezet (bestel_handmatig) telt ook mee als er nog niet
 * geteld is. Is er geen aantal te berekenen, dan komt het product in
 * `zonderAantal`, met wat er mist. Lukt één van de bronnen niet, dan komt er
 * een fout: een half gelezen lijst geeft een verkeerd aantal.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { alles, type Antwoord } from '@/lib/alles';
import { beoordeel, type Herkomst, type Mist, type TeBeoordelen } from '@/lib/kantoor/bestellen/voorstel';
import { laadVerkoop } from '@/lib/kantoor/bestellen/verkoop';
import type { BestelRegel } from '@/lib/winkel/bestellen';
import { geldendeDrempel } from '@/lib/winkel/voorraad';
import type { Slot } from '@/lib/winkel/rekenen';

export interface WinkelBestelRegel extends BestelRegel {
    leverancier_id: number | null;
    btw_pct: number;
    type: string;
    herkomst: Herkomst;
    /** Geen eigen minimum, maar het voorstel (genoeg voor 5 pakketten). */
    minimum_voorstel: boolean;
    /** Verkocht per week, in stuks of gram; null = nog te kort bijgehouden. */
    verkocht_per_week: number | null;
    /** Wat er aan deze regel ontbreekt; het aantal zelf klopt wel. */
    mist: Mist[];
}
/** Een product waar geen aantal voor te berekenen is, met wat er mist. */
export interface ZonderAantal { winkel_product_id: string; naam: string; leverancier_id: number | null; mist: Mist[]; uitleg: string }
export interface WinkelBestelling { regels: WinkelBestelRegel[]; zonderAantal: ZonderAantal[] }

interface ProductRij {
    id: string; naam: string; type: string; eenheid: 'stuk' | 'gram'; voorraad: unknown; drempel: unknown; par_niveau: unknown;
    bestel_hoeveelheid: unknown; bestel_eenheid_naam: string | null; bestel_prijs_cents: number | null; bestel_handmatig: unknown; leverancier_id: number | null; btw_pct: unknown;
}

type Leesfout = { message: string; code?: string } | null;
const getal = (x: unknown): number | null => (x == null ? null : Number(x));
/** Een tabel die er niet is (cateraar zonder winkel). */
export const geenTabel = (f: Leesfout) => f?.code === '42P01' || f?.code === 'PGRST205';
const eis = (f: Leesfout, wat: string) => { if (f && !geenTabel(f)) throw new Error(`${wat}: ${f.message}`); };

export async function laadWinkelBestelling(supabase: SupabaseClient, orgId: string, nu = new Date()): Promise<WinkelBestelling> {
    const { data: producten, error } = await alles<ProductRij>((a, b) => supabase
        .from('winkel_producten')
        .select('id, naam, type, eenheid, voorraad, drempel, par_niveau, bestel_hoeveelheid, bestel_eenheid_naam, bestel_prijs_cents, bestel_handmatig, leverancier_id, btw_pct')
        .eq('organization_id', orgId)
        .eq('actief', true)
        .order('id').range(a, b) as unknown as Antwoord<ProductRij>);
    /* Bestaan de winkeltabellen niet (andere cateraar), dan is er gewoon niets. Elke andere
       fout is een leesfout: die geven we door, anders lijkt het alsof er niets te bestellen is. */
    eis(error, 'winkelproducten');
    if (error || !producten.length) return { regels: [], zonderAantal: [] };

    type Lijn = { winkel_product_id: string; qty_ordered: unknown; qty_received: unknown };
    const [slots, artikelen, lijnen, verkoop] = await Promise.all([
        alles<Record<string, unknown>>((a, b) => supabase.from('winkel_artikel_slots').select('id, artikel_id, volgorde, slot_type, naam, hoeveelheid, eenheid, per, standaard_product_id, wisselbaar, alternatieven').eq('organization_id', orgId).order('id').range(a, b) as unknown as Antwoord<Record<string, unknown>>),
        alles<{ id: string; actief: boolean }>((a, b) => supabase.from('winkel_artikelen').select('id, actief').eq('organization_id', orgId).order('id').range(a, b) as unknown as Antwoord<{ id: string; actief: boolean }>),
        /* Niet per product opvragen: met honderden producten wordt het adres te lang en mislukt de vraag. */
        alles<Lijn>((a, b) => supabase.from('inkoop_order_lines')
            .select('winkel_product_id, qty_ordered, qty_received, concept_inkoop_orders!inner(status)')
            .eq('organization_id', orgId)
            .not('winkel_product_id', 'is', null)
            .eq('concept_inkoop_orders.status', 'sent')
            .order('id').range(a, b) as unknown as Antwoord<Lijn>),
        laadVerkoop(supabase, orgId, nu),
    ]);
    eis(slots.error, 'pakketten');
    eis(artikelen.error, 'artikelen');
    eis(lijnen.error, 'wat onderweg is');
    /* Gereserveerd (betaald of lopend, nog niet klaargezet) voor alle producten in
       één aanroep; zelfde regel als winkel_bezetting_product. Hier telt ook een
       afhaaltas-order van de site mee (Voorraad aan, V2), en de Toonbank heeft
       de voorraad zelf al verlaagd (V1). */
    const bezet = new Map<string, number>();
    const { data: vrij, error: vrijFout } = await supabase.rpc('winkel_vrij_producten', { p_org: orgId });
    if (!vrijFout) {
        for (const v of (vrij ?? []) as { product_id: string; gereserveerd: unknown }[]) bezet.set(v.product_id, Number(v.gereserveerd ?? 0));
    } else {
        await Promise.all(producten.filter((p) => p.voorraad != null).map(async ({ id }) => {
            const { data: n, error: fout } = await supabase.rpc('winkel_bezetting_product', { p_product_id: id, p_zonder_order: null });
            if (fout) throw new Error(`gereserveerd: ${fout.message}`);
            bezet.set(id, Number(n ?? 0));
        }));
    }
    const onderweg = new Map<string, number>();
    for (const l of lijnen.data) {
        const open = Math.max(0, Number(l.qty_ordered ?? 0) - Number(l.qty_received ?? 0));
        onderweg.set(l.winkel_product_id, (onderweg.get(l.winkel_product_id) ?? 0) + open);
    }
    const sl = slots.data.map((s) => ({ ...s, hoeveelheid: Number(s.hoeveelheid), alternatieven: s.alternatieven ?? [] })) as unknown as Slot[];
    const actief = new Set(artikelen.data.filter((a) => a.actief).map((a) => a.id));

    const uit: WinkelBestelling = { regels: [], zonderAantal: [] };
    for (const p of producten) {
        const minimum = geldendeDrempel({ id: p.id, drempel: getal(p.drempel) }, sl, actief);
        const leverancier_id = p.leverancier_id ?? null;
        const product: TeBeoordelen = {
            id: p.id, naam: p.naam, eenheid: p.eenheid, voorraad: getal(p.voorraad), voorraad_bezet: bezet.get(p.id) ?? 0,
            minimum: minimum.waarde, par_niveau: getal(p.par_niveau),
            bestel_hoeveelheid: getal(p.bestel_hoeveelheid), bestel_eenheid_naam: p.bestel_eenheid_naam ?? null, bestel_prijs_cents: p.bestel_prijs_cents ?? null,
            bestel_handmatig: getal(p.bestel_handmatig), leverancier_id,
        };
        const o = beoordeel(product, onderweg.get(p.id) ?? 0, verkoop, nu);
        if (o.regel) uit.regels.push({ ...o.regel, leverancier_id, btw_pct: Number(p.btw_pct ?? 9), type: p.type, herkomst: o.herkomst!, minimum_voorstel: minimum.bron === 'voorstel', verkocht_per_week: o.perWeek, mist: o.mist });
        else if (o.mist.length) uit.zonderAantal.push({ winkel_product_id: p.id, naam: p.naam, leverancier_id, mist: o.mist, uitleg: o.uitleg });
    }
    return uit;
}

/** Alleen de regels met een aantal. */
export const laadWinkelBestelRegels = async (supabase: SupabaseClient, orgId: string): Promise<WinkelBestelRegel[]> => (await laadWinkelBestelling(supabase, orgId)).regels;
