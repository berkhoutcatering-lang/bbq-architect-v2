import { Suspense } from 'react';
import { createServerSupabase } from '@/lib/supabase-server';
import { LoadingState } from '@/components/LoadingState';
import { alles, type Antwoord } from '@/lib/alles';
import { laadJaarVerkoop } from '@/lib/btwAangifteBronnen';
import { perFactuur } from '@/lib/factuurBijKassabon';
import type { Bon, Factuur } from '@/types';
import { jaaromzet, perMaand } from '@/lib/jaaromzet';
import type { JaarOmzet } from '@/lib/haalJaaromzet';
import FinancienClient, { type FinancienInitial } from './_components/FinancienClient';

export const dynamic = 'force-dynamic';

/* P0.31 — Financien hub Server Component shell.
   ────────────────────────────────────────────
   Prefetcht parallel alle data die de tabs delen, zodat first paint geen
   waterfall-spinner toont. Client-body (`FinancienClient`) gebruikt de
   initial-data als defaultVal voor `useSupabase` hooks — die doen vervolgens
   hun eigen refetch + realtime subscriber voor live updates.

   Tenant-isolatie via RLS-policies op elke tabel (org_id = auth.uid()->>org_id).
   We hoeven geen expliciet org-filter te zetten — Supabase doet dat automatisch
   met de user-scoped client. */
/** Kassa en webshop van dit jaar. Lukt het niet, dan `null`: het scherm haalt hem zelf op en zegt het als dat ook niet lukt. */
async function omzetVanDitJaar(supabase: Awaited<ReturnType<typeof createServerSupabase>>): Promise<JaarOmzet | null> {
    try {
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) return null;
        const { data: leden } = await supabase.from('organization_members').select('organization_id').eq('user_id', user.id).eq('status', 'active').limit(2);
        /* Bij meer bedrijven weet alleen de browser welk bedrijf aan staat. */
        if (leden?.length !== 1) return null;
        const jaar = new Date().getFullYear();
        const { facturen, verkoop, fout } = await laadJaarVerkoop(supabase, leden[0].organization_id as string, jaar);
        if (fout) throw new Error(fout);
        return { jaar, verkoop: perMaand(verkoop), kassabonnen: perFactuur(facturen), omzet: jaaromzet(facturen, verkoop, jaar) };
    } catch (e) {
        console.error('[financien] omzet:', e instanceof Error ? e.message : e);
        return null;
    }
}

export default async function FinancienPage() {
    const supabase = await createServerSupabase();

    const [
        offertesRes,
        facturenRes,
        eventsRes,
        bonnenRes,
        leveranciersRes,
        gerechtenRes,
        inventoryRes,
        timeLogsRes,
        omzet,
    ] = await Promise.all([
        supabase.from('offertes').select('*').order('datum', { ascending: false }).limit(500),
        /* Facturen en bonnen tellen op tot omzet en kosten, dus daarvan altijd alles. */
        alles<Factuur>((a, b) => supabase.from('facturen').select('*').order('id').range(a, b) as unknown as Antwoord<Factuur>),
        supabase.from('events').select('*').order('date', { ascending: false }).limit(500),
        alles<Bon>((a, b) => supabase.from('bonnen').select('*').order('id').range(a, b) as unknown as Antwoord<Bon>),
        supabase.from('leveranciers').select('id, naam, type').limit(200),
        supabase.from('gerechten').select('*').limit(500),
        supabase.from('inventory').select('*').limit(1000),
        supabase.from('time_logs').select('*').order('start_time', { ascending: false }).limit(1000),
        omzetVanDitJaar(supabase),
    ]);

    const initial: FinancienInitial = {
        offertes: offertesRes.data ?? [],
        /* Leeg laten bij een fout: dan haalt het scherm ze zelf op, en zegt het als dat ook niet lukt. */
        facturen: facturenRes.error ? undefined : facturenRes.data,
        events: eventsRes.data ?? [],
        bonnen: bonnenRes.error ? undefined : bonnenRes.data,
        leveranciers: leveranciersRes.data ?? [],
        gerechten: gerechtenRes.data ?? [],
        inventory: inventoryRes.data ?? [],
        timeLogs: timeLogsRes.data ?? [],
        omzet,
    };

    return (
        <Suspense fallback={<LoadingState label="Financiën laden" />}>
            <FinancienClient initial={initial} />
        </Suspense>
    );
}
