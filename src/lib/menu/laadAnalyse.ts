/** Wat Marges en Analyse allebei nodig hebben, één keer gelezen en één keer uitgerekend. Zo spreken ze elkaar niet tegen. */
import type { SupabaseClient } from '@supabase/supabase-js';
import { alles } from '@/lib/alles';

/* De rijen komen rauw uit de database, met jsonb in wisselende vormen. */
export interface AnalyseBron<T> { gerechten: T[]; events: any[]; offertes: any[]; voorraad: any[]; /** Waar = er lukte iets niet; toon dan geen cijfers. */ fout: boolean }

export async function laadAnalyse<T = any>(sb: SupabaseClient | null, kolommen: string): Promise<AnalyseBron<T>> {
    const leeg = { gerechten: [], events: [], offertes: [], voorraad: [], fout: true };
    if (!sb) return leeg;
    try {
        const [gerechten, events, offertes, voorraad] = await Promise.all([
            alles<any>((a, b) => sb.from('gerechten').select(kolommen).order('volgorde').order('id').range(a, b)),
            alles<any>((a, b) => sb.from('events').select('id, menu').order('id').range(a, b)),
            alles<any>((a, b) => sb.from('offertes').select('id, menu_selectie, basis_prijs_pp, aantal_gasten').order('id').range(a, b)),
            alles<any>((a, b) => sb.from('inventory').select('id, naam, unit, purchase_price, yield_factor').order('id').range(a, b)),
        ]);
        const mis = [gerechten, events, offertes, voorraad].find((x) => x.error);
        if (mis) { console.error('[analyse]', mis.error!.message); return leeg; }
        return { gerechten: gerechten.data, events: events.data, offertes: offertes.data, voorraad: voorraad.data, fout: false };
    } catch (e) {
        console.error('[analyse]', e);
        return leeg;
    }
}
