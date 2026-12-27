import { notFound } from 'next/navigation';
import { createServerSupabase } from '@/lib/supabase-server';
import { laadChef, laadSleutel, mijnOrg } from '@/lib/chef/laden';
import { proefVoorScherm } from '@/lib/chef/proefscherm';
import { NogNiet } from '../../_components/deel';
import ProefClient from '../../_components/ProefClient';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Keuken · Chef · proef' };

export default async function ProefPage({ params }: { params: Promise<{ id: string }> }) {
    const { id } = await params;
    const sb = await createServerSupabase();
    const wie = await mijnOrg(sb);
    const data = wie ? await laadChef(sb, wie.orgId) : null;
    if (!data || data.ontbreekt) return <NogNiet />;
    const proef = data.proeven.find((p) => p.id === id);
    if (!proef) notFound();
    return <ProefClient s={proefVoorScherm(data, proef, await laadSleutel(sb, id))} />;
}
