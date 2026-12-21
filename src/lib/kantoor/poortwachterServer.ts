/**
 * Poortwachter — serverdeel: een ketting starten, precies één keer.
 *
 * kantoor_ketens is uniek op (soort, bron_type, bron_id). We schrijven met
 * "on conflict do nothing": lopen twee taken tegelijk, of komt dezelfde
 * factuur nog eens langs, dan start er geen tweede ketting.
 *
 * De modus (schaduw of echt) komt uit kantoor_kettingsoorten. Een soort die
 * daar niet staat, draait in schaduw.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Afzenderregel } from './poortwachter';

export type Modus = 'schaduw' | 'echt';

export interface NieuweKetting {
    organization_id: string;
    soort: string;
    bron_type: string;
    bron_id: string;
    titel: string;
    status: 'schaduw' | 'wacht_op_jou' | 'klaar' | 'fout';
    plan: Record<string, unknown>;
    akkoord_niveau?: 0 | 1 | 2 | 3;
}

export interface Start { gestart: boolean; id: string | null; modus: Modus }

/** Per soort: schaduw of echt. Onbekend = schaduw. */
export async function laadModi(sb: SupabaseClient): Promise<Map<string, Modus>> {
    const { data, error } = await sb.from('kantoor_kettingsoorten').select('soort, modus');
    if (error) throw new Error(`kettingsoorten lezen: ${error.message}`);
    return new Map((data ?? []).map((r) => [r.soort as string, r.modus === 'echt' ? 'echt' : 'schaduw']));
}

/** De stand van één ketting: schaduw tenzij Mathijs hem op echt zette. De enige plek waar die keuze valt. */
export function modusVan(modi: Map<string, Modus>, soort: string): Modus {
    return modi.get(soort) ?? 'schaduw';
}

export async function laadAfzenders(sb: SupabaseClient, orgId: string): Promise<Afzenderregel[]> {
    const { data, error } = await sb.from('kantoor_afzenders').select('afzender, ketting').eq('organization_id', orgId);
    if (error) throw new Error(`afzenders lezen: ${error.message}`);
    return (data ?? []) as Afzenderregel[];
}

/** Start een ketting. Bestaat hij al voor deze bron, dan gebeurt er niets. */
export async function startKetting(sb: SupabaseClient, k: NieuweKetting, modi: Map<string, Modus>): Promise<Start> {
    const modus = modusVan(modi, k.soort);
    const { data, error } = await sb
        .from('kantoor_ketens')
        .upsert(
            {
                organization_id: k.organization_id,
                soort: k.soort,
                bron_type: k.bron_type,
                bron_id: k.bron_id,
                titel: k.titel,
                status: k.status,
                plan: k.plan,
                modus,
                akkoord_niveau: k.akkoord_niveau ?? 1,
            },
            { onConflict: 'soort,bron_type,bron_id', ignoreDuplicates: true },
        )
        .select('id');
    if (error) throw new Error(error.message);
    const rij = (data ?? [])[0] as { id?: string } | undefined;
    return { gestart: Boolean(rij?.id), id: rij?.id ?? null, modus };
}
