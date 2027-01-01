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
import { amsterdamDatum } from '@/lib/souschef/tijd';

export type Modus = 'schaduw' | 'echt';
export type Modi = Map<string, Modus>;

const alsModi = (rijen: { soort: unknown; modus: unknown }[] | null): Modi =>
    new Map((rijen ?? []).map((r) => [r.soort as string, r.modus === 'echt' ? 'echt' : 'schaduw']));

export async function laadModi(sb: SupabaseClient): Promise<Modi> {
    const { data, error } = await sb.from('kantoor_kettingsoorten').select('soort, modus');
    if (error) throw new Error(`kettingsoorten lezen: ${error.message}`);
    return alsModi(data);
}

/** De enige schakelaar met een knop. Vaste soort: drank en levering kunnen hier nooit mee aan. */
export async function zetOnbekendeMailOp(sb: SupabaseClient, modus: Modus): Promise<void> {
    const nu = new Date();
    const { data, error } = await sb.from('kantoor_kettingsoorten')
        .update({ modus, ...(modus === 'echt' ? { echt_sinds: amsterdamDatum(nu) } : {}), updated_at: nu.toISOString() }).eq('soort', 'twijfel').select('soort');
    if (error || !data?.length) throw new Error(error?.message ?? 'soort twijfel bestaat niet');
}

/** Vandaag aangezet? Dan komen de eerste vragen pas morgen. */
export async function onbekendeMailNetAan(sb: SupabaseClient, nu = new Date()): Promise<boolean> {
    const { data, error } = await sb.from('kantoor_kettingsoorten').select('modus, echt_sinds').eq('soort', 'twijfel').maybeSingle();
    if (error) throw new Error(`kettingsoorten lezen: ${error.message}`);
    return data?.modus === 'echt' && data.echt_sinds === amsterdamDatum(nu);
}

/** De stand van de schakelaar: hiermee begint nieuw werk. */
export const modusVan = (modi: Modi, soort: string): Modus => modi.get(soort) ?? 'schaduw';

/** De stand die nu geldt voor iets dat al loopt. */
export const standVan = (modi: Modi, k: { soort: string; modus?: string | null }): Modus =>
    k.modus === 'echt' && modusVan(modi, k.soort) === 'echt' ? 'echt' : 'schaduw';

/**
 * Mag "Klaar" op het uitpakscherm deze levering boeken? Alleen als leveringen nu
 * op echt staan, de levering in diezelfde echt-periode binnenkwam en haar ketting
 * echt is. Zelfde regel als kantoor_uitpak_slot in de database. Een leesfout gooit.
 */
export async function uitpakStand(sb: SupabaseClient, orgId: string, invoerId: string): Promise<Modus> {
    const [invoer, soorten] = await Promise.all([
        sb.from('voorraad_invoer').select('ketting_id, kantoor_echt_periode').eq('id', invoerId).eq('organization_id', orgId).maybeSingle(),
        sb.from('kantoor_kettingsoorten').select('soort, modus, echt_periode'),
    ]);
    const fout = invoer.error ?? soorten.error;
    if (fout) throw new Error(`stand lezen: ${fout.message}`);
    const sinds = invoer.data?.kantoor_echt_periode;
    const levering = (soorten.data ?? []).find((r) => r.soort === 'levering');
    if (!invoer.data?.ketting_id || !sinds || levering?.modus !== 'echt' || levering.echt_periode !== sinds) return 'schaduw';
    const { data: ketting, error } = await sb.from('kantoor_ketens').select('soort, modus').eq('id', invoer.data.ketting_id).eq('organization_id', orgId).maybeSingle();
    if (error) throw new Error(`stand lezen: ${error.message}`);
    return ketting ? standVan(alsModi(soorten.data), ketting as { soort: string; modus: string }) : 'schaduw';
}

/**
 * Voor een hele lijst leveringen in één keer: staan ze op echt, en boekt het kantoor deze ene zelf?
 * Zelfde regel als uitpakStand, met het dossier erbij, zoals kantoor_levering_echt in de database.
 */
export async function laadLeveringstand(sb: SupabaseClient): Promise<{ echt: boolean; boektZelf: (l: { periode?: string | null; ketting?: string | null; dossier?: string | null }) => boolean }> {
    const { data, error } = await sb.from('kantoor_kettingsoorten').select('soort, modus, echt_periode').eq('soort', 'levering');
    if (error) throw new Error(`stand lezen: ${error.message}`);
    const echt = modusVan(alsModi(data), 'levering') === 'echt', nu = data?.[0]?.echt_periode as string | null | undefined;
    return { echt, boektZelf: (l) => echt && Boolean(nu) && l.periode === nu && l.ketting === 'echt' && l.dossier === 'echt' };
}

/**
 * Tellijsten zonder het proefwerk. Een telling bij een gelezen factuur (dossier) of een lijst die je zelf
 * maakte blijft altijd staan; een lijst van een ketting alleen als die ketting echt draait. Een leesfout gooit.
 * `sb` met de serversleutel: kantoor_ketens is niet voor de browser.
 */
export async function zonderProeflijsten<T extends { ketting_id: string | null; dossier_id: string | null }>(sb: SupabaseClient, orgId: string, lijsten: T[]): Promise<T[]> {
    const vanKetting = [...new Set(lijsten.flatMap((l) => (l.ketting_id && !l.dossier_id ? [l.ketting_id] : [])))];
    if (!vanKetting.length) return lijsten;
    const [modi, { data, error }] = await Promise.all([laadModi(sb), sb.from('kantoor_ketens').select('id, soort, modus').eq('organization_id', orgId).in('id', vanKetting)]);
    if (error) throw new Error(`kettingen lezen: ${error.message}`);
    const echt = new Set(((data ?? []) as { id: string; soort: string; modus: string }[]).filter((k) => standVan(modi, k) === 'echt').map((k) => k.id));
    return lijsten.filter((l) => !l.ketting_id || l.dossier_id || echt.has(l.ketting_id));
}

/** Dezelfde regel als filter op kantoor_ketens. */
export function alleenEcht<Q>(vraag: Q, modi: Modi): Q {
    const echt = [...modi].filter(([, m]) => m === 'echt').map(([s]) => s);
    /* Het type van een Supabase-vraag is te diep om hier na te gaan; hij komt er hetzelfde uit. */
    const q = vraag as { eq(k: string, v: string): { in(k: string, v: string[]): unknown } };
    return q.eq('modus', 'echt').in('soort', echt) as Q;
}
