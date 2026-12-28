import { redirect } from 'next/navigation';
import { toonbankLid } from '@/app/verkoop/toonbank/_lib/lid';
import { alles, type Antwoord } from '@/lib/alles';
import { NAKIJK_KOLOMMEN, nakijkBon, type BonRijRuw } from '@/lib/bonnenNakijken';
import { leesDicht } from '@/lib/dal/afgesloten';
import { vandaagAmsterdam } from '@/lib/toonbank/overzicht';
import Nakijken from './Nakijken';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Bonnen nakijken', description: 'Eén bon per keer nakijken en bevestigen voor de btw.' };

export default async function NakijkPagina({ searchParams }: { searchParams: Promise<{ k?: string | string[]; bon?: string | string[] }> }) {
    const { k, bon } = await searchParams;
    const { supabase, orgId, isAdmin } = await toonbankLid();
    if (!orgId || !isAdmin) redirect('/');
    /* Ook de bevestigde bonnen, zonder die is een dubbele niet te zien. */
    const [{ data, error }, org, dicht, oudeFoto] = await Promise.all([
        alles<BonRijRuw>((van, tot) => supabase.from('bonnen').select(NAKIJK_KOLOMMEN).eq('organization_id', orgId).order('id').range(van, tot) as unknown as Antwoord<BonRijRuw>),
        supabase.from('organizations').select('name').eq('id', orgId).maybeSingle(),
        leesDicht(supabase, orgId),
        alles<{ id: number }>((van, tot) => supabase.from('bonnen').select('id').eq('organization_id', orgId).is('file_path', null).neq('image_url', '').order('id').range(van, tot) as unknown as Antwoord<{ id: number }>),
    ]);
    const metFoto = new Set((oudeFoto.data ?? []).map((r) => r.id));
    return <Nakijken bonnen={error || !dicht || oudeFoto.error ? null : data.map((r) => nakijkBon(r, metFoto))} dicht={dicht ?? undefined} vandaag={vandaagAmsterdam(new Date())} eigenNaam={(org.data?.name as string | undefined) ?? null}
        kwartaal={typeof k === 'string' ? k : null} beginBon={typeof bon === 'string' ? Number(bon) || null : null} />;
}
