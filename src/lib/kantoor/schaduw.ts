/**
 * Schaduw of echt — de enige plek die dat bepaalt.
 *
 * De hoofdschakelaar is kantoor_kettingsoorten, per soort. Iets is alleen echt
 * als de schakelaar nu op echt staat én het zelf als echt begonnen is:
 *  - schakelaar op schaduw: alles van die soort is meteen schaduw, ook wat al loopt;
 *  - schakelaar op echt: alleen wat daarna start is echt. Oud schaduwwerk
 *    (misschien al met de hand gedaan) wordt niet alsnog uitgevoerd.
 * Onbekend is schaduw.
 *
 * Let op: zet geen schakelaar op echt voordat migratie 20261229090000_kantoor_een_stand
 * live staat. Zonder die migratie wordt een ketting die ooit echt was, bij uit en
 * weer aan opnieuw echt.
 *
 * "Klaar" op het uitpakscherm boekt alleen als uitpakStand echt is (besluit
 * Mathijs, 22-12-2026). De database houdt het zelf ook tegen (kantoor_uitpak_slot).
 *
 * De kolom modus op een ketting zegt dus alleen hoe hij begon. Lees hem nooit
 * los; ga altijd langs standVan of alleenEcht.
 */
import type { SupabaseClient } from '@supabase/supabase-js';

export type Modus = 'schaduw' | 'echt';
export type Modi = Map<string, Modus>;

export async function laadModi(sb: SupabaseClient): Promise<Modi> {
    const { data, error } = await sb.from('kantoor_kettingsoorten').select('soort, modus');
    if (error) throw new Error(`kettingsoorten lezen: ${error.message}`);
    return new Map((data ?? []).map((r) => [r.soort as string, r.modus === 'echt' ? 'echt' : 'schaduw']));
}

/** De stand van de schakelaar: hiermee begint nieuw werk. */
export const modusVan = (modi: Modi, soort: string): Modus => modi.get(soort) ?? 'schaduw';

/** De stand die nu geldt voor iets dat al loopt. */
export const standVan = (modi: Modi, k: { soort: string; modus?: string | null }): Modus =>
    k.modus === 'echt' && modusVan(modi, k.soort) === 'echt' ? 'echt' : 'schaduw';

/** Mag "Klaar" op het uitpakscherm boeken? Alleen als leveringen én deze ketting echt zijn. */
export const uitpakStand = (modi: Modi, ketting: { soort: string; modus?: string | null } | null | undefined): Modus =>
    ketting && modusVan(modi, 'levering') === 'echt' ? standVan(modi, ketting) : 'schaduw';

/** Dezelfde regel als filter op kantoor_ketens. */
export function alleenEcht<Q>(vraag: Q, modi: Modi): Q {
    const echt = [...modi].filter(([, m]) => m === 'echt').map(([s]) => s);
    /* Het type van een Supabase-vraag is te diep om hier na te gaan; hij komt er hetzelfde uit. */
    const q = vraag as { eq(k: string, v: string): { in(k: string, v: string[]): unknown } };
    return q.eq('modus', 'echt').in('soort', echt) as Q;
}
