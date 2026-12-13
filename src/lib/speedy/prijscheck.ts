/**
 * Speedy System — melding bij een nieuwe prijslijst.
 *
 * Na een sync van de leverancierscatalogus leggen we de kiloprijs van elke
 * gekoppelde grondstof naast wat er in Speedy staat. Is er iets veranderd
 * waarover nog geen melding is gestuurd, dan komt er één melding in de bel:
 * "Prijs gewijzigd, x producten onder de marge".
 *
 * Er wordt hier geen prijs overgenomen. Dat doet de gebruiker zelf, in Speedy,
 * met de knop bij de grondstof. Het rekenwerk staat in rekenen.ts.
 *
 * Draait ook met de service-client (de sync-route), dus de organisatie gaat
 * op elke vraag expliciet mee.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { INSTELLING_KOLOMMEN, laadKoppelingen, regelsUitRij } from './laden';
import { prijsMeldingTekst, prijsWijzigingen, type Bouwsteen, type Product } from './rekenen';

export const SPEEDY_PRIJS_MELDING = 'speedy_prijs';

type GrondstofRij = { id: string; naam: string; prijs_per_kg_cents: number; supplier_product_id: number | string | null; gemelde_prijs_cents: number | null };

/** Geeft terug over hoeveel grondstoffen er nu een melding is gemaakt (0 = niets nieuws). */
export async function meldSpeedyPrijswijzigingen(sb: SupabaseClient, orgId: string): Promise<number> {
    const g = await sb.from('speedy_grondstoffen').select('id, naam, prijs_per_kg_cents, supplier_product_id, gemelde_prijs_cents')
        .eq('organization_id', orgId).eq('actief', true).not('supplier_product_id', 'is', null);
    if (g.error) throw new Error(g.error.message);
    const gekoppeld = ((g.data ?? []) as GrondstofRij[]).map((r) => ({ ...r, supplier_product_id: Number(r.supplier_product_id) }));
    if (gekoppeld.length === 0) return 0;

    const koppelingen = await laadKoppelingen(sb, gekoppeld.map((r) => r.supplier_product_id), orgId);
    const kiloprijs = new Map<number, number | null>(Object.values(koppelingen).map((k) => [k.id, k.kiloprijs_cents]));
    /* Alleen wat nog niet gemeld is: dezelfde prijs van de leverancier komt maar één keer in de bel. */
    const nieuw = gekoppeld.filter((r) => {
        const nu = kiloprijs.get(r.supplier_product_id) ?? null;
        return nu != null && nu !== r.prijs_per_kg_cents && nu !== r.gemelde_prijs_cents;
    });
    if (nieuw.length === 0) return 0;

    const [p, pb, b, inst] = await Promise.all([
        sb.from('speedy_producten').select('id, naam, tak, status, grondstof_id, gram_rauw, verpakking_cents, prijs_incl_cents, btw_pct, seconden_per_stuk, thuis_bereiden, notitie, bron, artikel_id')
            .eq('organization_id', orgId).neq('status', 'gestopt').in('grondstof_id', nieuw.map((r) => r.id)),
        sb.from('speedy_product_bouwstenen').select('product_id, bouwsteen_id, aantal').eq('organization_id', orgId),
        sb.from('speedy_bouwstenen').select('id, kosten_per_stuk_cents').eq('organization_id', orgId),
        sb.from('speedy_instellingen').select(INSTELLING_KOLOMMEN).eq('organization_id', orgId).maybeSingle(),
    ]);
    if (p.error || pb.error || b.error) throw new Error((p.error ?? pb.error ?? b.error)!.message);
    const links = new Map<string, { bouwsteen_id: string; aantal: number }[]>();
    for (const r of (pb.data ?? []) as { product_id: string; bouwsteen_id: string; aantal: number | string }[]) {
        links.set(r.product_id, [...(links.get(r.product_id) ?? []), { bouwsteen_id: r.bouwsteen_id, aantal: Number(r.aantal) }]);
    }
    const producten = ((p.data ?? []) as (Omit<Product, 'bouwstenen' | 'btw_pct'> & { btw_pct: number | string })[])
        .map((r) => ({ ...r, btw_pct: Number(r.btw_pct), bouwstenen: links.get(r.id) ?? [] }));
    const B = new Map(((b.data ?? []) as Pick<Bouwsteen, 'id' | 'kosten_per_stuk_cents'>[]).map((r) => [r.id, r]));

    const melding = prijsWijzigingen(nieuw, kiloprijs, producten, B, regelsUitRij(inst.error ? null : (inst.data as Record<string, unknown> | null)));
    const tekst = prijsMeldingTekst(melding);
    if (!tekst) return 0;

    const { error } = await sb.from('notifications').insert({
        organization_id: orgId, user_id: null, type: SPEEDY_PRIJS_MELDING, title: tekst.titel, body: tekst.tekst,
        link: '/winkel/speedy?tab=grondstoffen',
        metadata: { grondstoffen: melding.wijzigingen, onder_marge: melding.onderMarge.map((x) => x.product_id) },
    });
    if (error) throw new Error(error.message);

    /* Onthouden wat gemeld is. Lukt dat niet, dan komt de melding hooguit nog een keer. */
    await Promise.all(melding.wijzigingen.map((w) => sb.from('speedy_grondstoffen')
        .update({ gemelde_prijs_cents: w.nieuw_cents }).eq('id', w.grondstof_id).eq('organization_id', orgId)));
    return melding.wijzigingen.length;
}
