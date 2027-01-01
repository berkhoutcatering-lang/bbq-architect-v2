'use server';

import { z } from 'zod';
import { createServerSupabase } from '@/lib/supabase-server';
import { laadBron } from '@/lib/kantoor/pakketten/laden';
import { nieuw, type Bron } from '@/lib/kantoor/pakketten/pakket';
import type { ActieBron } from '@/lib/kantoor/pakketten/advies';
import { laadKassaverkoop } from '@/lib/kantoor/pakketten/verkoop';
import { laadBuffers } from '@/lib/kantoor/pakketten/buffer';
import { laadKeukenDagen } from '@/lib/kantoor/pakketten/keuken';
import { vandaagISO } from '@/lib/websiteBijsturing';

type Antwoord<T> = { data: T; organisatie: string; gebruiker: string } | { error: string };
type Client = Awaited<ReturnType<typeof createServerSupabase>>;

async function metWinkel<T>(keuze: unknown, lees: (sb: Client, orgId: string) => Promise<T>): Promise<Antwoord<T>> {
    const gekozen = z.string().uuid().safeParse(keuze);
    if (!gekozen.success) return { error: 'Kies eerst je winkel.' };
    try {
        const supabase = await createServerSupabase();
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) return { error: 'Log opnieuw in om de winkelvoorraad te bekijken.' };
        const { data, error } = await supabase.from('organization_members').select('organization_id')
            .eq('user_id', user.id).eq('status', 'active').eq('organization_id', gekozen.data).maybeSingle();
        if (error || data?.organization_id !== gekozen.data) return { error: 'Je hebt geen toegang tot deze winkel.' };
        return { organisatie:gekozen.data, gebruiker:user.id, data:await lees(supabase, gekozen.data) };
    } catch {
        return { error: 'De winkelvoorraad is niet volledig gelezen. Probeer het opnieuw.' };
    }
}

export async function leesPakketVoorraad(keuze: unknown): Promise<Antwoord<Bron>> {
    return metWinkel(keuze, laadBron);
}

/** Alleen op verzoek. Stuur geen bonnen, boekingen, taakteksten of klanten naar dit scherm. */
export async function leesActieBron(keuze: unknown): Promise<Antwoord<ActieBron>> {
    return metWinkel(keuze, async (sb, orgId) => {
        const nu = new Date();
        const vandaag = vandaagISO(nu);
        const dagen = nieuw(vandaag).afhalen.map(a => a.dag);
        const [bron, taken, verkoop, buffer] = await Promise.all([
            laadBron(sb,orgId), laadKeukenDagen(sb,orgId,dagen),
            laadKassaverkoop(sb,orgId,nu), laadBuffers(sb,orgId,nu),
        ]);
        const ids = new Set(bron.producten.map(p => p.id));
        const eigen = (m: Record<string,number> | null) =>
            m && Object.fromEntries(Object.entries(m).filter(([id]) => ids.has(id)));
        return { ...bron, vandaag, taken, kassa:eigen(verkoop), buffers:eigen(buffer) };
    });
}

export async function beheerWeekaanbod(keuze: unknown) {
    const { verwerkWeekaanbod } = await import('@/lib/kantoor/pakketten/website');
    return verwerkWeekaanbod(keuze);
}
