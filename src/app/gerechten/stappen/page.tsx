/** /gerechten/stappen — de best verkochte gerechten met een voorstel voor de stappen, om na te kijken. */
import { notFound } from 'next/navigation';
import { toonbankLid } from '@/app/verkoop/toonbank/_lib/lid';
import { laadStappenStand, type StappenStand } from '@/lib/keukenplanner/topTienLaden';
import { bewaarStappen } from './actions';
import Stappen from './Stappen';

export const metadata = { title: 'Stappen bij gerechten · BBQ Architect' };
export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function StappenPagina({ searchParams }: { searchParams: Promise<{ gerecht?: string }> }) {
    const { gerecht } = await searchParams;
    const { supabase, orgId } = await toonbankLid();
    if (!orgId) notFound();
    const een = gerecht && UUID.test(gerecht) ? gerecht.toLowerCase() : null;
    let stand: StappenStand | null = null;
    try { stand = await laadStappenStand(supabase, orgId, new Date(), een); } catch (e) { console.error('[stappen] lezen:', e instanceof Error ? e.message : e); }
    return <Stappen stand={stand} open={een} bewaar={bewaarStappen} />;
}
