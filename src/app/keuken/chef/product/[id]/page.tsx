import { notFound } from 'next/navigation';
import { createServerSupabase } from '@/lib/supabase-server';
import { laadBeweringen, laadChef, laadPassages, mijnOrg } from '@/lib/chef/laden';
import { NogNiet } from '../../_components/deel';
import ProductClient from '../../_components/ProductClient';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Keuken · Chef · product' };

export default async function ProductPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string }> }) {
    const [{ id }, { tab }] = await Promise.all([params, searchParams]);
    const sb = await createServerSupabase();
    const wie = await mijnOrg(sb);
    const data = wie ? await laadChef(sb, wie.orgId) : null;
    if (!wie || !data || data.ontbreekt) return <NogNiet />;
    const product = data.producten.find((p) => p.id === id);
    if (!product) notFound();
    const [componenten, gerechten, materieel, beweringen] = await Promise.all([
        sb.from('components').select('id, naam:name').eq('organization_id', wie.orgId).order('name').limit(500),
        sb.from('gerechten').select('id, naam').eq('organization_id', wie.orgId).order('naam').limit(500),
        sb.from('materieel').select('id, naam').eq('organization_id', wie.orgId).order('naam').limit(500),
        laadBeweringen(sb, wie.orgId, id),
    ]);
    const passages = await laadPassages(sb, wie.orgId, [...new Set(beweringen.map((b) => b.passage_id))]);
    const lijst = (r: { data: { id: unknown; naam: unknown }[] | null }) => (r.data ?? []).map((x) => ({ id: String(x.id), naam: String(x.naam) }));
    return <ProductClient product={product} data={data} componenten={lijst(componenten)} gerechten={lijst(gerechten)} materieel={lijst(materieel)} beweringen={beweringen} passages={passages} startTab={tab} />;
}
