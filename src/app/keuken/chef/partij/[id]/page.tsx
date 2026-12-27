import { notFound } from 'next/navigation';
import { createServerSupabase } from '@/lib/supabase-server';
import { laadChef, mijnOrg } from '@/lib/chef/laden';
import { NogNiet } from '../../_components/deel';
import PartijClient from '../../_components/PartijClient';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Keuken · Chef · partij' };

export default async function PartijPage({ params }: { params: Promise<{ id: string }> }) {
    const { id } = await params;
    const sb = await createServerSupabase();
    const wie = await mijnOrg(sb);
    const data = wie ? await laadChef(sb, wie.orgId) : null;
    if (!data || data.ontbreekt) return <NogNiet />;
    const run = data.runs.find((r) => r.id === id);
    if (!run) notFound();
    return <PartijClient run={run} data={data} />;
}
