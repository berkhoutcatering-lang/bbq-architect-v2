// Wie is er ingelogd, en mag BBQ Architect voor die persoon mailen? Eén plek voor routes en acties.
import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createServerSupabase, createServiceSupabase } from '@/lib/supabase-server';
import { gmailToegang } from '@/lib/souschef/gmailServer';
import { maakGmail, type Gmail } from './gmailApi';

export type KoppelReden = 'niet_ingesteld' | 'niet_gekoppeld' | 'verlopen' | 'oude_toestemming';

export type MailSessie =
    | { ok: true; sb: SupabaseClient; svc: SupabaseClient; userId: string; orgId: string; gmail: Gmail; account: string | null }
    | { ok: false; reden: 'niet_ingelogd' | 'geen_organisatie' }
    | { ok: false; reden: 'koppelen'; waarom: KoppelReden; userId: string; orgId: string };

export async function mailSessie(): Promise<MailSessie> {
    const sb = await createServerSupabase();
    const { data: { user } } = await sb.auth.getUser();
    if (!user) return { ok: false, reden: 'niet_ingelogd' };
    const { data: lid } = await sb.from('organization_members').select('organization_id')
        .eq('user_id', user.id).eq('status', 'active').order('created_at').limit(1).maybeSingle();
    const orgId = lid?.organization_id as string | undefined;
    if (!orgId) return { ok: false, reden: 'geen_organisatie' };
    const svc = createServiceSupabase();
    const t = await gmailToegang(svc, user.id, orgId);
    if (t.ok === false) return { ok: false, reden: 'koppelen', waarom: t.reden, userId: user.id, orgId };
    if (!t.magMailen) return { ok: false, reden: 'koppelen', waarom: 'oude_toestemming', userId: user.id, orgId };
    return { ok: true, sb, svc, userId: user.id, orgId, gmail: maakGmail(t.token), account: t.email };
}
