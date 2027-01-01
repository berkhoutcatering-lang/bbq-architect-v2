import { createServerSupabase } from '@/lib/supabase-server';
import { laadEtiketten } from '@/lib/etiket/gegevens';
import EtikettenClient from './_components/EtikettenClient';

export const dynamic = 'force-dynamic';

export const metadata = {
    title: 'Winkel · Etiketten',
    description: 'Ingrediënten en allergenen per product, opgeteld uit wat erin zit.',
};

export default async function EtikettenPage({ searchParams }: { searchParams: Promise<{ product?: string }> }) {
    const { product } = await searchParams;
    const supabase = await createServerSupabase();
    const { data: { user } } = await supabase.auth.getUser();
    const { data: lid } = user
        ? await supabase.from('organization_members').select('organization_id').eq('user_id', user.id).eq('status', 'active').limit(1).maybeSingle()
        : { data: null };
    const data = lid?.organization_id ? await laadEtiketten(supabase, lid.organization_id as string) : { klaar: false, producten: [], kaarten: [], bouwstenen: [] };
    return <EtikettenClient data={data} openProductId={product ?? null} />;
}
