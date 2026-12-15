/**
 * /systeem — control-room hub.
 *
 * Server Component: haalt system-health data op (AI-spend, gebruikers,
 * gerechten) en rendert drie cijfers + hub-cards. De kop komt van het
 * werkblad (client component binnen deze server shell); de tabbladen staan
 * in de werkruimtebalk.
 */

import { createServerSupabase } from '@/lib/supabase-server';
import { Werkblad, WerkbladKop, Cijfers, Cijfer } from '@/components/werkblad/Werkblad';
import { formatEur } from '@/lib/format';
import SysteemHubCards from './_components/SysteemHubCards';

export const dynamic = 'force-dynamic';

interface SystemHealthData {
    aiSpendCentsThisMonth: number;
    aiCallsThisMonth: number;
    activeUsers: number;
    activeDishes: number;
}

async function loadHealth(): Promise<SystemHealthData> {
    const sb = await createServerSupabase();
    const monthStart = new Date();
    monthStart.setUTCDate(1);
    monthStart.setUTCHours(0, 0, 0, 0);
    const monthStartIso = monthStart.toISOString();

    /* Drie queries parallel. Bij failure: 0-fallback zodat de page nooit breekt
       op een healt-strip die zelf out-of-band is. RLS filtert al per org. */
    const [aiRes, usersRes, dishesRes] = await Promise.all([
        sb.from('ai_usage')
            .select('cost_eur_cents', { count: 'exact' })
            .gte('created_at', monthStartIso),
        sb.from('organization_members')
            .select('user_id', { count: 'exact', head: true })
            .eq('status', 'active'),
        sb.from('gerechten')
            .select('id', { count: 'exact', head: true })
            .eq('is_in_wizard', true),
    ]);

    const aiSpendCents = (aiRes.data ?? []).reduce(
        (sum: number, row: { cost_eur_cents?: number | null }) => sum + (row.cost_eur_cents ?? 0),
        0,
    );

    return {
        aiSpendCentsThisMonth: aiSpendCents,
        aiCallsThisMonth: aiRes.count ?? 0,
        activeUsers: usersRes.count ?? 0,
        activeDishes: dishesRes.count ?? 0,
    };
}

export default async function SysteemHub() {
    const health = await loadHealth();

    return (
        <Werkblad>
            <WerkbladKop
                titel="Systeem"
                uitleg={{
                    intro: 'Alles wat je één keer instelt en daarna zelden aanraakt.',
                    punten: [
                        { lead: 'Instellingen', text: 'voor bedrijfsgegevens, logo en huisstijl op offertes en facturen.' },
                        { lead: 'Koppelingen', text: 'om Moneybird, Mollie en Google Calendar aan te sluiten.' },
                        { lead: 'Hulp', text: 'als je vastloopt: korte artikelen en contact met support.' },
                    ],
                }}
            />

            <Cijfers>
                <Cijfer kop="AI-kosten deze maand" waarde={formatEur(health.aiSpendCentsThisMonth / 100)} sub={health.aiCallsThisMonth + ' aanvragen'} />
                <Cijfer kop="Gebruikers" waarde={health.activeUsers} sub="Actief in je team" href="/gebruikers" />
                <Cijfer kop="Gerechten in de offerte" waarde={health.activeDishes} sub="Te kiezen in de wizard" href="/gerechten" />
            </Cijfers>

            <SysteemHubCards />
        </Werkblad>
    );
}
