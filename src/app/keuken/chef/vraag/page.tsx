import { createServerSupabase } from '@/lib/supabase-server';
import { mijnOrg, tabelOntbreekt } from '@/lib/chef/laden';
import type { StelUitkomst } from '@/lib/chef/stel';
import { NogNiet, TERUG } from '../_components/deel';
import VraagClient, { type OudeVraag } from '../_components/VraagClient';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Keuken · Chef · vraag' };

export default async function VraagPage({ searchParams }: { searchParams: Promise<{ v?: string }> }) {
    const { v } = await searchParams;
    const sb = await createServerSupabase();
    const wie = await mijnOrg(sb);
    if (!wie) return <NogNiet />;
    const { data, error } = await sb.from('chef_vragen').select('id, vraag, status, bewijs, antwoord, product_id, created_at').eq('organization_id', wie.orgId).order('created_at', { ascending: false }).limit(20);
    if (tabelOntbreekt(error?.code)) return <NogNiet />;
    const oud: OudeVraag[] = (data ?? []).map((r) => ({
        id: r.id, vraag: r.vraag, op: r.created_at,
        u: (r.status === 'veiligheid' || r.status === 'grens' ? { status: r.status, vast: r.antwoord, id: r.id } : { status: r.status, antwoord: r.antwoord, bundel: r.bewijs, id: null, productId: r.product_id, reden: null }) as StelUitkomst,
    }));
    return <VraagClient begin={(v ?? '').slice(0, 1500)} oud={oud} terug={TERUG} />;
}
