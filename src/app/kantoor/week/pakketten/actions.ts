'use server';

import { z } from 'zod';
import { createServerSupabase } from '@/lib/supabase-server';
import { laadBron } from '@/lib/kantoor/pakketten/laden';
import type { Bron } from '@/lib/kantoor/pakketten/pakket';

type Antwoord = { data: Bron; organisatie: string; gebruiker: string } | { error: string };

export async function leesPakketVoorraad(keuze: unknown): Promise<Antwoord> {
    const gekozen = z.string().uuid().safeParse(keuze);
    if (!gekozen.success) return { error: 'Kies eerst je winkel.' };
    try {
        const supabase = await createServerSupabase();
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) return { error: 'Log opnieuw in om de winkelvoorraad te bekijken.' };
        // Kies alleen uit de actieve lidmaatschappen van deze sessie.
        const { data, error } = await supabase.from('organization_members').select('organization_id')
            .eq('user_id', user.id).eq('status', 'active').eq('organization_id', gekozen.data).maybeSingle();
        if (error || !data?.organization_id) return { error: 'Je hebt geen toegang tot deze winkel.' };
        const orgId: string = data.organization_id;
        return { data: await laadBron(supabase, orgId), organisatie: orgId, gebruiker: user.id };
    } catch {
        return { error: 'De winkelvoorraad is niet volledig gelezen. Probeer het opnieuw.' };
    }
}
