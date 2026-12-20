/** Wie roept aan: ingelogd en lid van een organisatie. Server-only. */
import { createServerSupabase } from '@/lib/supabase-server';

export async function wie(): Promise<{ userId: string; orgId: string } | Response> {
    const sb = await createServerSupabase();
    const { data: { user } } = await sb.auth.getUser();
    if (!user) return Response.json({ error: 'Niet ingelogd' }, { status: 401 });
    const { data: member } = await sb.from('organization_members').select('organization_id').eq('user_id', user.id).eq('status', 'active').limit(1).maybeSingle();
    const orgId = member?.organization_id as string | undefined;
    if (!orgId) return Response.json({ error: 'Geen organisatie' }, { status: 403 });
    return { userId: user.id, orgId };
}

export const fout = (e: unknown, status = 500) => Response.json({ error: e instanceof Error ? e.message : String(e) }, { status });
