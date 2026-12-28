/**
 * Zet je iets los bij de voorraad, zonder bestelling, dan is er niets om "is dat deze?" bij te vragen.
 * Boekte het kantoor hetzelfde product net al na het tellen, dan kan het dezelfde doos zijn. Deze vraag
 * komt dan eerst op het scherm. Ja of nee zegt Mathijs; het kantoor gokt niet.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { hoeveelheidKort } from '@/lib/winkel/voorraad';
import { DAGEN } from './zelfingevoerd';

interface Mutatie { hoeveelheid: number | string; created_at: string; idempotency_key: string | null; winkel_producten: { naam: string; eenheid: string } | null }

/** De vraag, of null als het kantoor deze producten de laatste veertien dagen niet boekte. Niet te lezen: een fout, nooit stil doorgaan. */
export async function netDoorKantoor(sb: SupabaseClient, orgId: string, producten: string[], nu = new Date()): Promise<string | null> {
    if (!producten.length) return null;
    const { data, error } = await sb.from('winkel_voorraad_mutaties').select('hoeveelheid, created_at, idempotency_key, winkel_producten(naam, eenheid)')
        .eq('organization_id', orgId).eq('type', 'ontvangst').in('winkel_product_id', producten).like('idempotency_key', 'kantoor:%')
        .gte('created_at', new Date(nu.getTime() - DAGEN * 86_400_000).toISOString()).order('created_at', { ascending: false }).limit(1);
    if (error) throw error;
    const m = (data as unknown as Mutatie[] | null)?.[0];
    if (!m) return null;
    const dag = new Date(m.created_at).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', timeZone: 'Europe/Amsterdam' });
    const wat = m.winkel_producten ? `${hoeveelheidKort(Number(m.hoeveelheid), m.winkel_producten.eenheid as 'stuk' | 'gram')} van ${m.winkel_producten.naam}` : 'dit product';
    return `Op ${dag} is ${wat} al geteld en geboekt bij Uitpakken. Is dit een andere doos? Dan komt hij er nu bij.`;
}
