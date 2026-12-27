import { createServerSupabase } from '@/lib/supabase-server';
import { laadChef, mijnOrg } from '@/lib/chef/laden';
import { NogNiet } from './_components/deel';
import ChefOverzicht from './_components/ChefOverzicht';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Keuken · Chef', description: 'Per product: recept, partijen, proeven en wat er besloten is. En een chef die antwoordt met bronnen.' };

export default async function ChefPage() {
    const sb = await createServerSupabase();
    const wie = await mijnOrg(sb);
    const data = wie ? await laadChef(sb, wie.orgId) : null;
    if (!data || data.ontbreekt) return <NogNiet />;
    return <ChefOverzicht data={data} />;
}
