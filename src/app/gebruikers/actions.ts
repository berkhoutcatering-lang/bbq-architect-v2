'use server';

/**
 * Wie mag leveringen tellen? Alleen de eigenaar (Admin) ziet en verandert dit.
 *
 *  - een teller is geen lid (kantoor_rechten.alleen): hij ziet geen prijzen, en niets anders;
 *  - een gewoon lid kan het recht erbij krijgen, maar kan wel prijzen zien.
 *
 * De database controleert het zelf ook (kantoor_recht_zet). Staat de migratie van de teller nog
 * niet live, dan is het antwoord { aan: false } en laat het scherm dit deel weg.
 */
import { z } from 'zod';
import { revalidatePath } from 'next/cache';
import { createServerSupabase, createServiceSupabase } from '@/lib/supabase-server';

export interface Teller { userId: string; naam: string | null; email: string | null; actief: boolean }
export type Telrechten = { aan: false } | { aan: true; tellers: Teller[]; /** Leden met het recht om te tellen. */ leden: string[] };

/* Tabel, kolom of functie is er nog niet. */
const ONTBREEKT = ['42P01', '42703', '42883', 'PGRST200', 'PGRST202', 'PGRST204', 'PGRST205'];
const Org = z.object({ orgId: z.string().uuid() });

async function alsEigenaar(orgId: string) {
    const supabase = await createServerSupabase();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return null;
    const { data } = await supabase.from('organization_members').select('role').eq('organization_id', orgId).eq('user_id', user.id).eq('status', 'active').maybeSingle();
    return data?.role === 'Admin' ? supabase : null;
}

export async function leesTelrechten(input: unknown): Promise<{ data: Telrechten } | { error: string }> {
    const p = Org.safeParse(input);
    if (!p.success) return { error: 'Geen geldige aanvraag.' };
    if (!(await alsEigenaar(p.data.orgId))) return { error: 'Alleen de eigenaar ziet wie er mag tellen.' };
    const svc = createServiceSupabase();
    const { data: rijen, error } = await svc.from('kantoor_rechten').select('user_id, actief, alleen').eq('organization_id', p.data.orgId).eq('recht', 'tellen').order('gezet_at');
    if (error) return ONTBREEKT.includes(error.code) ? { data: { aan: false } } : { error: 'Wie er mag tellen is nu niet te lezen. Ververs de pagina.' };
    const alleen = (rijen ?? []).filter((r) => r.alleen);
    const { data: wie } = alleen.length ? await svc.from('profiles').select('user_id, naam, email').in('user_id', alleen.map((r) => r.user_id as string)) : { data: [] };
    return { data: {
        aan: true,
        tellers: alleen.map((r) => { const w = (wie ?? []).find((x) => x.user_id === r.user_id); return { userId: r.user_id as string, naam: (w?.naam as string | null) ?? null, email: (w?.email as string | null) ?? null, actief: Boolean(r.actief) }; }),
        leden: (rijen ?? []).filter((r) => !r.alleen && r.actief).map((r) => r.user_id as string),
    } };
}

/** Aan of uit. Uit is meteen: de database vraagt het bij elke telling opnieuw. */
export async function zetTelrecht(input: unknown): Promise<{ data: { actief: boolean } } | { error: string }> {
    const p = Org.extend({ userId: z.string().uuid(), actief: z.boolean() }).safeParse(input);
    if (!p.success) return { error: 'Geen geldige aanvraag.' };
    const supabase = await alsEigenaar(p.data.orgId);
    if (!supabase) return { error: 'Alleen de eigenaar bepaalt wie er mag tellen.' };
    const { error } = await supabase.rpc('kantoor_recht_zet', { p_org: p.data.orgId, p_user: p.data.userId, p_recht: 'tellen', p_actief: p.data.actief });
    if (error) return { error: error.code === '42501' ? 'Alleen de eigenaar bepaalt wie er mag tellen.' : error.code === 'P0002' ? 'Deze persoon hoort hier niet meer bij. Ververs de pagina.' : 'Dit is niet bewaard. Probeer het zo nog eens.' };
    revalidatePath('/gebruikers');
    return { data: { actief: p.data.actief } };
}
