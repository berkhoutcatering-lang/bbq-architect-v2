// Server-kant van de Gmail-koppeling: sleuteltje bewaren en een geldige toegang ophalen.
import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { heeftLeesrecht, magMailen, ontsleutel, toegang, versleutel } from './gmail';

export function googleInstellingen(): { clientId: string; geheim: string } | null {
    const clientId = process.env.GOOGLE_CLIENT_ID ?? '';
    const geheim = process.env.GOOGLE_CLIENT_SECRET ?? '';
    return clientId && geheim ? { clientId, geheim } : null;
}

export async function bewaarKoppeling(svc: SupabaseClient, o: { userId: string; orgId: string; email: string | null; refresh: string; scope: string }) {
    const g = googleInstellingen();
    if (!g) throw new Error('Google is niet ingesteld.');
    const { error } = await svc.from('google_koppelingen').upsert({
        user_id: o.userId, organization_id: o.orgId, email: o.email,
        refresh_token_versleuteld: versleutel(o.refresh, g.geheim), scope: o.scope, updated_at: new Date().toISOString(),
    }, { onConflict: 'user_id' });
    if (error) throw new Error(error.message);
}

export type Toegang = { ok: true; token: string; email: string | null; magMailen: boolean } | { ok: false; reden: 'niet_ingesteld' | 'niet_gekoppeld' | 'verlopen' };

/** Een toegangssleutel voor Gmail van deze gebruiker, of waarom niet. */
export async function gmailToegang(svc: SupabaseClient, userId: string, orgId: string): Promise<Toegang> {
    const g = googleInstellingen();
    if (!g) return { ok: false, reden: 'niet_ingesteld' };
    const { data } = await svc.from('google_koppelingen').select('refresh_token_versleuteld, scope, email')
        .eq('user_id', userId).eq('organization_id', orgId).maybeSingle();
    if (!data || !heeftLeesrecht(String(data.scope))) return { ok: false, reden: 'niet_gekoppeld' };
    try {
        const token = await toegang({ refresh: ontsleutel(data.refresh_token_versleuteld as string, g.geheim), clientId: g.clientId, geheim: g.geheim });
        return { ok: true, token, email: (data.email as string | null) ?? null, magMailen: magMailen(String(data.scope)) };
    } catch (e) {
        /* Ingetrokken in Google, wachtwoord gewijzigd, of nieuw geheim: opnieuw koppelen.
           Een haperend netwerk is geen verlopen koppeling: die fout gaat gewoon door. */
        const m = e instanceof Error ? e.message : '';
        if (m === 'invalid_grant' || m === 'invalid_client' || m === 'unauthorized_client' || m.startsWith('Onbekend formaat') || m.includes('authenticate')) return { ok: false, reden: 'verlopen' };
        throw e;
    }
}
