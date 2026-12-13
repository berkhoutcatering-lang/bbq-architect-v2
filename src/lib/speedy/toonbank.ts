/**
 * Speedy System ↔ Toonbank.
 *
 * Een Speedy-product komt op de kassa als een gewoon artikel
 * (winkel_artikelen), in dezelfde vorm als een product dat je via
 * Winkel → Assortiment toevoegt (src/app/winkel/actions.ts, nieuwProduct):
 * een winkelproduct, een toonbankartikel en één vak dat de twee verbindt.
 * Zonder dat vak is een artikel niet verkoopbaar.
 *
 * De prijs staat op twee plekken (artikel en winkelproduct); die houden we
 * hier samen gelijk aan de prijs in Speedy. Voorraad raakt dit nooit.
 */
import type { SupabaseClient } from '@supabase/supabase-js';

/** De groep op het verkoopscherm van de Toonbank. */
export const TOONBANK_GROEP = 'Vers vlees';
/** Het soort winkelproduct; al het verse vlees staat zo in de winkel. */
const PRODUCT_TYPE = 'vleeswaar';

export interface SpeedyVoorToonbank { id: string; naam: string; prijs_incl_cents: number; btw_pct: number }

export type ToonbankUitkomst = { ok: true; artikelId: string; nieuw: boolean } | { ok: false; fout: string };

function slugVan(naam: string): string {
    const basis = naam.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50) || 'product';
    return `${basis}-${Math.random().toString(36).slice(2, 6)}`;
}

/** Het ene winkelproduct achter een artikel (één vak met een vast product), anders null. */
async function productAchterArtikel(supabase: SupabaseClient, orgId: string, artikelId: string): Promise<string | null> {
    const { data } = await supabase.from('winkel_artikel_slots').select('standaard_product_id').eq('artikel_id', artikelId).eq('organization_id', orgId).limit(2);
    const slots = (data ?? []) as { standaard_product_id: string | null }[];
    return slots.length === 1 ? slots[0].standaard_product_id : null;
}

/**
 * Zet de prijs (en btw) van Speedy op het artikel en op het winkelproduct
 * erachter. Geeft een foutmelding terug, of null als het gelukt is.
 */
export async function werkToonbankPrijsBij(supabase: SupabaseClient, orgId: string, artikelId: string, prijsCents: number, btwPct: number): Promise<string | null> {
    const { data, error } = await supabase.from('winkel_artikelen')
        .update({ prijs_cents: prijsCents, btw_pct: btwPct })
        .eq('id', artikelId).eq('organization_id', orgId).select('id').maybeSingle();
    if (error) return 'De prijs op de Toonbank kon niet worden bijgewerkt.';
    if (!data) return 'Het artikel op de Toonbank bestaat niet meer.';
    const productId = await productAchterArtikel(supabase, orgId, artikelId);
    if (productId) {
        const p = await supabase.from('winkel_producten').update({ winkelprijs_incl_cents: prijsCents, btw_pct: btwPct }).eq('id', productId).eq('organization_id', orgId);
        if (p.error) return 'De prijs van het winkelproduct kon niet worden bijgewerkt.';
    }
    return null;
}

/** De afdeling waar het andere verse vlees ligt: daar waar de meeste artikelen uit de groep staan. */
async function vleesAfdeling(supabase: SupabaseClient, orgId: string): Promise<string | null> {
    const { data: artikelen } = await supabase.from('winkel_artikelen').select('id').eq('organization_id', orgId).eq('toonbank_groep', TOONBANK_GROEP).limit(500);
    const ids = ((artikelen ?? []) as { id: string }[]).map((a) => a.id);
    if (ids.length === 0) return null;
    const { data: slots } = await supabase.from('winkel_artikel_slots').select('standaard_product_id').eq('organization_id', orgId).in('artikel_id', ids);
    const producten = ((slots ?? []) as { standaard_product_id: string | null }[]).map((s) => s.standaard_product_id).filter((id): id is string => !!id);
    if (producten.length === 0) return null;
    const { data: plekken } = await supabase.from('winkel_plaatsingen').select('locatie_id').eq('organization_id', orgId).eq('rol', 'verkoop').in('product_id', producten);
    const tel = new Map<string, number>();
    for (const p of (plekken ?? []) as { locatie_id: string }[]) tel.set(p.locatie_id, (tel.get(p.locatie_id) ?? 0) + 1);
    return [...tel].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

/**
 * Zet een Speedy-product op de Toonbank: koppel het aan een bestaand artikel
 * (`bestaandArtikelId`) of maak een nieuw. In beide gevallen krijgt het
 * artikel de prijs per stuk uit Speedy. De koppeling zelf (speedy_producten.
 * artikel_id) zet de aanroeper.
 */
export async function zetOpToonbank(supabase: SupabaseClient, orgId: string, product: SpeedyVoorToonbank, bestaandArtikelId: string | null): Promise<ToonbankUitkomst> {
    if (bestaandArtikelId) {
        const { data: a } = await supabase.from('winkel_artikelen').select('id, verkoop_per, kanalen, toonbank_groep')
            .eq('id', bestaandArtikelId).eq('organization_id', orgId).maybeSingle();
        if (!a) return { ok: false, fout: 'Dit artikel bestaat niet (meer).' };
        if (a.verkoop_per !== 'stuk') return { ok: false, fout: 'Dit artikel gaat op gewicht; Speedy rekent per stuk.' };
        const { data: bezet } = await supabase.from('speedy_producten').select('naam').eq('organization_id', orgId).eq('artikel_id', bestaandArtikelId).neq('id', product.id).limit(1).maybeSingle();
        if (bezet) return { ok: false, fout: `Dit artikel hangt al aan ${bezet.naam}.` };
        const kanalen = ['webshop', 'toonbank', 'event'].filter((k) => k === 'toonbank' || ((a.kanalen as string[] | null) ?? []).includes(k));
        const { error } = await supabase.from('winkel_artikelen')
            .update({ kanalen, toonbank_groep: (a.toonbank_groep as string | null) ?? TOONBANK_GROEP, actief: true })
            .eq('id', bestaandArtikelId).eq('organization_id', orgId);
        if (error) return { ok: false, fout: 'Het artikel kon niet op de Toonbank gezet worden.' };
        const fout = await werkToonbankPrijsBij(supabase, orgId, bestaandArtikelId, product.prijs_incl_cents, product.btw_pct);
        if (fout) return { ok: false, fout };
        return { ok: true, artikelId: bestaandArtikelId, nieuw: false };
    }

    const { data: wp, error: pFout } = await supabase.from('winkel_producten').insert({
        organization_id: orgId, naam: product.naam, type: PRODUCT_TYPE, eenheid: 'stuk', prijs_per: 1,
        winkelprijs_incl_cents: product.prijs_incl_cents, btw_pct: product.btw_pct, actief: true,
    }).select('id').single();
    if (pFout || !wp) return { ok: false, fout: 'Het winkelproduct kon niet aangemaakt worden.' };
    const productId = wp.id as string;
    const ruimOp = async (artikelId?: string) => {
        if (artikelId) await supabase.from('winkel_artikelen').delete().eq('id', artikelId).eq('organization_id', orgId);
        await supabase.from('winkel_producten').delete().eq('id', productId).eq('organization_id', orgId);
    };

    const { data: artikel, error: aFout } = await supabase.from('winkel_artikelen').insert({
        organization_id: orgId, slug: slugVan(product.naam), naam: product.naam, eenheid: 'per stuk',
        prijs_cents: product.prijs_incl_cents, btw_pct: product.btw_pct, actief: true, publiek: false,
        kanalen: ['toonbank'], toonbank_groep: TOONBANK_GROEP, verkoop_per: 'stuk',
    }).select('id').single();
    if (aFout || !artikel) { await ruimOp(); return { ok: false, fout: 'Het toonbankartikel kon niet aangemaakt worden.' }; }
    const artikelId = artikel.id as string;

    const { error: sFout } = await supabase.from('winkel_artikel_slots').insert({
        organization_id: orgId, artikel_id: artikelId, volgorde: 1, slot_type: PRODUCT_TYPE, naam: product.naam,
        hoeveelheid: 1, eenheid: 'stuk', per: 'stuk', standaard_product_id: productId,
    });
    if (sFout) { await ruimOp(artikelId); return { ok: false, fout: 'Het artikel kon niet verkoopbaar gemaakt worden.' }; }

    /* Op de afdeling bij het andere vlees. Lukt dat niet, dan staat het product gewoon nog niet ingedeeld. */
    const afdeling = await vleesAfdeling(supabase, orgId);
    if (afdeling) {
        await supabase.from('winkel_plaatsingen').insert({ organization_id: orgId, product_id: productId, locatie_id: afdeling, rol: 'verkoop' });
    }
    return { ok: true, artikelId, nieuw: true };
}
