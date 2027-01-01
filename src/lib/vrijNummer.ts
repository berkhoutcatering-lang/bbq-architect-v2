/**
 * Het volgende vrije factuur- of offertenummer, vers uit de database.
 *
 * Het nummer kwam uit de lijst op het scherm. Die kan oud zijn (de bewaarde stand, een tweede toestel), en dan
 * kreeg een nieuwe factuur een nummer dat al bestond.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { alles, type Antwoord } from '@/lib/alles';
import { nextNummer } from '@/lib/utils';

export type NummerTabel = 'facturen' | 'offertes';

/** Gooit een fout als de nummers niet te lezen zijn: dan liever geen nummer dan een dubbel nummer. */
export async function vrijNummer(
    sb: SupabaseClient<any, any, any>, tabel: NummerTabel, orgId: string, prefix: string,
): Promise<string> {
    const { data, error } = await alles<{ nummer: string | null }>((a, b) =>
        sb.from(tabel).select('nummer').eq('organization_id', orgId).order('id').range(a, b) as unknown as Antwoord<{ nummer: string | null }>);
    if (error) throw new Error('Het volgende nummer is nu niet op te halen. Probeer het zo nog eens.');
    return nextNummer(prefix, data.map((r) => r.nummer));
}

/** Het gewenste nummer als dat nog vrij is, anders het eerstvolgende vrije. */
export async function vrijOf(
    sb: SupabaseClient<any, any, any>, tabel: NummerTabel, orgId: string, nummer: string,
): Promise<string> {
    const { data, error } = await sb.from(tabel).select('id').eq('organization_id', orgId).eq('nummer', nummer).limit(1);
    if (error) throw new Error('Het nummer is nu niet te controleren. Er is niets opgeslagen.');
    return (data ?? []).length > 0 ? vrijNummer(sb, tabel, orgId, prefixVan(nummer)) : nummer;
}

/** Het nummer bestaat al (unieke regel in de database). */
export const isDubbelNummer = (error: { code?: string; message?: string } | null | undefined): boolean =>
    error?.code === '23505' && /nummer/i.test(error.message ?? '');

/** "F2026-" uit "F2026-018": alles vóór de cijfers aan het eind. */
export const prefixVan = (nummer: string): string => nummer.replace(/\d+$/, '');
