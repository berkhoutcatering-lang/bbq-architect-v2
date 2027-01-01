/**
 * De allergenen van één bouwsteen, voor de keukensticker. Bekend is het pas
 * als een mens het heeft nagekeken: via de productkaart, via de receptuur, of
 * bevestigd bij de bouwsteen zelf. Anders zegt de sticker dat het niet bekend is.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { alles } from '@/lib/alles';
import { allergenenTekst } from './allergenen';
import { berekenEtiket, type Bronnen, type Onderdeel, type Productkaart } from './berekenen';

export interface BouwsteenAllergenen {
    allergenen: string[];
    kanBevatten: string[];
    /** false = (nog) niet alles nagekeken; een lege lijst betekent dan niets. */
    bekend: boolean;
}

export interface EigenAllergeen { label: string; bevestigd: boolean }

export function bouwsteenAllergenen(id: number, bronnen: Bronnen, kaart: Productkaart | null, eigen: EigenAllergeen[]): BouwsteenAllergenen {
    const onderdelen: Onderdeel[] = bronnen.recepturen.get(id)?.onderdelen ?? (kaart ? [{ naam: kaart.naam, gram: null, kaart_id: kaart.id, component_id: null }] : []);
    const vast = eigen.filter((e) => e.bevestigd).map((e) => e.label);
    if (onderdelen.length === 0) return { allergenen: vast, kanBevatten: [], bekend: vast.length > 0 };
    const u = berekenEtiket(onderdelen, bronnen, id);
    return { allergenen: allergenenTekst(u.bevat), kanBevatten: allergenenTekst(u.kanBevatten), bekend: u.compleet };
}

/** Zo staat het op de sticker en in beeld: nooit een lege regel, nooit een stille nul. */
export function allergenenRegel(a: { allergenen: readonly string[]; kanBevatten?: readonly string[]; bekend: boolean }): string {
    const sporen = a.kanBevatten?.length ? `; kan bevatten: ${a.kanBevatten.join(', ')}` : '';
    if (a.allergenen.length) return `Allergenen: ${a.allergenen.join(', ')}${sporen}${a.bekend ? '' : ' (nog niet alles nagekeken)'}`;
    return a.bekend ? `Allergenen: geen${sporen}` : 'Allergenen: nog niet bekend';
}

type Rij = Record<string, unknown>;

export async function laadBouwsteenAllergenen(supabase: SupabaseClient, orgId: string, id: number): Promise<BouwsteenAllergenen> {
    const [eigen, kaarten, regels] = await Promise.all([
        supabase.from('component_allergens').select('allergen_code, ai_suggested, confirmed_at, allergens(nl_label)').eq('component_id', id).eq('organization_id', orgId),
        alles<Rij>((a, b) => supabase.from('productkaarten').select('id, naam, etiketnaam, bevat, kan_bevatten, component_id, bevestigd_at').eq('organization_id', orgId).order('id').range(a, b)),
        alles<Rij>((a, b) => supabase.from('etiket_onderdelen').select('component_id, naam, productkaart_id, onderdeel_component_id').eq('organization_id', orgId).not('component_id', 'is', null).order('volgorde').order('id').range(a, b)),
    ]);
    const vast = ((eigen.data ?? []) as Rij[]).map((r): EigenAllergeen => {
        const l = r.allergens as { nl_label: string } | { nl_label: string }[] | null;
        return { label: (Array.isArray(l) ? l[0]?.nl_label : l?.nl_label) ?? String(r.allergen_code), bevestigd: !r.ai_suggested || r.confirmed_at != null };
    });
    /* Staan de tabellen er nog niet (of lukt lezen niet), dan telt alleen wat bij de bouwsteen zelf bevestigd is. */
    if (kaarten.error || regels.error) return { allergenen: vast.filter((e) => e.bevestigd).map((e) => e.label), kanBevatten: [], bekend: !eigen.error && vast.some((e) => e.bevestigd) };
    const perKaart = new Map(kaarten.data.map((k) => [String(k.id), {
        id: String(k.id), naam: String(k.naam), etiketnaam: String(k.etiketnaam), ingredienten: null,
        bevat: (k.bevat as string[]) ?? [], kan_bevatten: (k.kan_bevatten as string[]) ?? [], bevestigd: k.bevestigd_at != null,
    } satisfies Productkaart]));
    const recepturen = new Map<number, { naam: string; onderdelen: Onderdeel[] }>();
    for (const r of regels.data) {
        const c = Number(r.component_id);
        const rec = recepturen.get(c) ?? { naam: '', onderdelen: [] };
        rec.onderdelen.push({ naam: String(r.naam), gram: null, kaart_id: (r.productkaart_id as string | null) ?? null, component_id: r.onderdeel_component_id == null ? null : Number(r.onderdeel_component_id) });
        recepturen.set(c, rec);
    }
    const eigenKaart = kaarten.data.find((k) => Number(k.component_id) === id && k.component_id != null);
    return bouwsteenAllergenen(id, { kaarten: perKaart, recepturen }, eigenKaart ? perKaart.get(String(eigenKaart.id))! : null, vast);
}
