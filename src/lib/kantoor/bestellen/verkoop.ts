/**
 * Server-only: wat er de laatste vier weken verkocht is, uit het logboek van de
 * winkelvoorraad. Gedeeld door "bijna op" in de week en het bestelvoorstel, zodat
 * die twee altijd van dezelfde verkoop uitgaan.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { alles, type Antwoord } from '@/lib/alles';
import { VERKOOP_DAGEN, type AfboekingRij } from '@/lib/kantoor/week/week';
import { amsterdamDag } from '@/lib/today/vandaagBlokken';

export interface Verkoop {
    /** Alleen verkopen, kassa en webshop. Min = verkocht. */
    afboekingen: AfboekingRij[];
    /** De eerste dag van het logboek; null = er is nog niets geboekt. */
    sinds: string | null;
    /** Producten die deze vier weken vanaf nul begonnen, met die dag. Daarvoor kon er niets verkocht worden. */
    begonnen: ReadonlyMap<string, string>;
}

interface Mutatie { winkel_product_id: string; type: string; hoeveelheid: unknown; resultaat: unknown; created_at: string }

/**
 * Producten waar aan het begin niets van lag, met de dag waarop er voor het eerst iets bijkwam (of toch
 * verkocht werd). Een telling van 0 is nog geen begin: het boeken van een eerste levering zet die er altijd
 * voor, en van een lege plank is niets te verkopen. De regels staan op volgorde van boeken.
 */
export function eersteDagen(regels: readonly Omit<Mutatie, 'type'>[]): Map<string, string> {
    const begonnen = new Map<string, string>(), klaar = new Set<string>();
    for (const r of regels) {
        const erna = Number(r.resultaat), ervoor = erna - Number(r.hoeveelheid);
        if (klaar.has(r.winkel_product_id) || (ervoor === 0 && erna === 0)) continue;
        klaar.add(r.winkel_product_id);
        if (ervoor === 0) begonnen.set(r.winkel_product_id, amsterdamDag(new Date(r.created_at)));
    }
    return begonnen;
}

export async function laadVerkoop(sb: SupabaseClient, orgId: string, nu: Date): Promise<Verkoop> {
    const vanaf = new Date(nu.getTime() - VERKOOP_DAGEN * 86_400_000).toISOString();
    const mutaties = () => sb.from('winkel_voorraad_mutaties');
    /* Alle bladzijden: in een drukke maand zijn er meer dan duizend verkopen, en wie er dan een deel mist, ziet te weinig opraken. */
    const [m, eerste] = await Promise.all([
        alles<Mutatie>((a, b) => mutaties().select('winkel_product_id, type, hoeveelheid, resultaat, created_at').eq('organization_id', orgId).gte('created_at', vanaf).order('id').range(a, b) as unknown as Antwoord<Mutatie>),
        mutaties().select('created_at').eq('organization_id', orgId).order('created_at').limit(1).maybeSingle(),
    ]);
    for (const r of [m, eerste]) if (r.error) throw new Error(r.error.message);
    const begonnen = eersteDagen(m.data);
    const sinds = eerste.data?.created_at as string | undefined;
    return {
        afboekingen: m.data.filter((r) => r.type === 'verkoop_kassa' || r.type === 'verkoop_online').map((r) => ({ winkel_product_id: r.winkel_product_id, hoeveelheid: Number(r.hoeveelheid) })),
        sinds: sinds ? amsterdamDag(new Date(sinds)) : null, begonnen,
    };
}
