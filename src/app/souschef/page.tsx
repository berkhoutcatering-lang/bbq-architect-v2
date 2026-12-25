import { redirect } from 'next/navigation';
import { createServerSupabase } from '@/lib/supabase-server';
import { laadGesprekWeergave } from '@/lib/souschef/gesprekWeergave';
import { laadVandaagStrook } from '@/lib/souschef/lezen';
import { amsterdamDatum, amsterdamTijd, dagNaam } from '@/lib/souschef/tijd';
import Souschef from './_components/Souschef';

export const dynamic = 'force-dynamic';
/* Ja op een factuur uit de mail laat de bonnenlezer werken: dat duurt soms een minuut. */
export const maxDuration = 120;

const GMAIL_MELDING: Record<string, string> = {
    gekoppeld: 'Gmail is gekoppeld. Vraag maar: zet de factuur uit de laatste mail van Veerbeek in het bonnenkistje.',
    geweigerd: 'Gmail is niet gekoppeld: je gaf bij Google geen toestemming.',
    geen_toestemming: 'Gmail is niet gekoppeld: het vinkje voor het lezen van je mail stond uit. Probeer het opnieuw en laat dat vinkje aan.',
    mislukt: 'Gmail koppelen lukte niet. Probeer het opnieuw.',
    niet_ingesteld: 'Gmail koppelen is in BBQ Architect nog niet ingesteld.',
};

/** De telefoon-souschef: de strook van vandaag en het gesprek van vandaag. */
export default async function SouschefPagina({ searchParams }: { searchParams: Promise<{ gmail?: string; beginscherm?: string }> }) {
    const sb = await createServerSupabase();
    const { data: { user } } = await sb.auth.getUser();
    if (!user) redirect('/login?redirect=/souschef');
    const { data: lid } = await sb.from('organization_members').select('organization_id')
        .eq('user_id', user.id).eq('status', 'active').order('created_at').limit(1).maybeSingle();
    const orgId = lid?.organization_id as string | undefined;
    if (!orgId) redirect('/');

    const nu = new Date();
    const { gmail, beginscherm } = await searchParams;
    const dag = amsterdamDatum(nu);
    const [strook, begin] = await Promise.all([
        laadVandaagStrook(sb, orgId, nu).catch(() => ({ ophalen: 0, teDoen: 0, omzetCents: null })),
        laadGesprekWeergave(sb, user.id, dag),
    ]);

    const uur = Number(amsterdamTijd(nu).slice(0, 2));
    const groet = uur < 12 ? 'Goedemorgen' : uur < 18 ? 'Goedemiddag' : 'Goedenavond';
    return <Souschef dag={dag} datum={dagNaam(dag)} groet={groet} strook={strook} begin={begin} melding={gmail ? GMAIL_MELDING[gmail] : undefined} beginscherm={beginscherm !== undefined} />;
}
