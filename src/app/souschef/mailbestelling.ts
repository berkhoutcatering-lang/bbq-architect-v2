'use server';
// Bestellingen uit de mail die op een Ja wachten. Ja zelf gaat via bevestigVoorstel, net als bij de souschef.
import { z } from 'zod';
import { createServerSupabase, createServiceSupabase } from '@/lib/supabase-server';
import type { MailHerkomst } from '@/lib/mail/bestelling';
import { BestelVoorstelSchema, kaartVanBestelling } from '@/lib/souschef/bestelling';
import type { VoorstelKaart } from '@/lib/souschef/kaarten';
import { zoekArtikelen } from '@/lib/souschef/lezen';
import { amsterdamDatum } from '@/lib/souschef/tijd';

export interface MailBestelling { kaart: VoorstelKaart & { status: 'open' | 'mislukt'; uitslag?: string }; mail: MailHerkomst }

async function ingelogd() {
    const sb = await createServerSupabase();
    const { data: { user } } = await sb.auth.getUser();
    if (!user) return null;
    const { data } = await sb.from('organization_members').select('organization_id').eq('user_id', user.id).eq('status', 'active').order('created_at').limit(1).maybeSingle();
    return data?.organization_id ? { sb, orgId: data.organization_id as string } : null;
}

export async function laadMailBestellingen(): Promise<{ data: MailBestelling[] } | { error: string }> {
    const s = await ingelogd();
    if (!s) return { error: 'Log opnieuw in.' };
    const { data, error } = await s.sb.from('souschef_voorstellen').select('id, velden, status, fout')
        .eq('organization_id', s.orgId).eq('soort', 'bestelling').in('status', ['open', 'mislukt']).not('velden->mail', 'is', null)
        .order('created_at').limit(50);
    if (error) return { error: 'De bestellingen uit de mail konden niet geladen worden.' };
    if (!data?.length) return { data: [] };
    const artikelen = await zoekArtikelen(s.sb, s.orgId, '').catch(() => null);
    if (!artikelen) return { error: 'De producten konden niet geladen worden.' };
    const vandaag = amsterdamDatum(new Date());
    return { data: data.flatMap((r): MailBestelling[] => {
        const v = BestelVoorstelSchema.safeParse(r.velden);
        if (!v.success) return [];
        return [{ kaart: { ...kaartVanBestelling(v.data, artikelen, vandaag, r.id as string), status: r.status as 'open' | 'mislukt', ...(r.fout ? { uitslag: r.fout as string } : {}) }, mail: (r.velden as { mail: MailHerkomst }).mail }];
    }) };
}

/** Toch geen bestelling: weg uit de planning. De mail zelf blijft staan. */
export async function geenBestelling(input: unknown): Promise<{ ok: true } | { error: string }> {
    const p = z.object({ id: z.string().uuid() }).safeParse(input);
    if (!p.success) return { error: 'Ongeldig voorstel.' };
    const s = await ingelogd();
    if (!s) return { error: 'Log opnieuw in.' };
    const { data, error } = await createServiceSupabase().from('souschef_voorstellen')
        .update({ status: 'uitgevoerd', resultaat: { tekst: 'Geen bestelling.', weggezet: true }, uitgevoerd_at: new Date().toISOString() })
        .eq('id', p.data.id).eq('organization_id', s.orgId).eq('soort', 'bestelling').in('status', ['open', 'mislukt']).not('velden->mail', 'is', null).select('id');
    if (error || !data?.length) return { error: 'Dat lukte niet. Ververs de pagina.' };
    return { ok: true };
}
