import { redirect } from 'next/navigation';
import { createServerSupabase } from '@/lib/supabase-server';
import { laadGesprek } from '@/lib/souschef/gesprek';
import { laadVandaagStrook } from '@/lib/souschef/lezen';
import { amsterdamDatum, amsterdamTijd, dagNaam } from '@/lib/souschef/tijd';
import { naarWeergave, type VoorstelStatus } from '@/lib/souschef/weergave';
import Souschef from './_components/Souschef';

export const dynamic = 'force-dynamic';

/** De telefoon-souschef: de strook van vandaag en het gesprek van vandaag. */
export default async function SouschefPagina() {
    const sb = await createServerSupabase();
    const { data: { user } } = await sb.auth.getUser();
    if (!user) redirect('/login?redirect=/souschef');
    const { data: lid } = await sb.from('organization_members').select('organization_id')
        .eq('user_id', user.id).eq('status', 'active').order('created_at').limit(1).maybeSingle();
    const orgId = lid?.organization_id as string | undefined;
    if (!orgId) redirect('/');

    const nu = new Date();
    const dag = amsterdamDatum(nu);
    const [strook, gesprek] = await Promise.all([
        laadVandaagStrook(sb, orgId, nu).catch(() => ({ ophalen: 0, teDoen: 0, omzetCents: null })),
        laadGesprek(sb, user.id, dag),
    ]);

    /* Kaartjes van eerder vandaag: hun stand komt uit de database, niet uit het gesprek. */
    const statussen: Record<string, { status: VoorstelStatus; tekst?: string }> = {};
    if (gesprek) {
        const { data } = await sb.from('souschef_voorstellen').select('id, status, resultaat, fout').eq('gesprek_id', gesprek.id);
        for (const v of data ?? []) {
            const tekst = v.status === 'uitgevoerd' ? (v.resultaat as { tekst?: string } | null)?.tekst : v.fout ?? undefined;
            statussen[v.id as string] = { status: v.status as VoorstelStatus, ...(tekst ? { tekst } : {}) };
        }
    }

    const uur = Number(amsterdamTijd(nu).slice(0, 2));
    const groet = uur < 12 ? 'Goedemorgen' : uur < 18 ? 'Goedemiddag' : 'Goedenavond';
    return <Souschef dag={dag} datum={dagNaam(dag)} groet={groet} strook={strook} begin={naarWeergave(gesprek?.berichten ?? [], statussen)} />;
}
