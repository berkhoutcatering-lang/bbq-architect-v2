/**
 * GET /api/kantoor/paspoort/lijst — alle actieve bieren met de stand van hun paspoort.
 * Bovenaan de bieren zonder alcoholpercentage in de winkel (de decemberbieren).
 */
import { createServiceSupabase } from '@/lib/supabase-server';
import { tel, PRODUCT_VAKJES, productVolledig, type Vakjes } from '@/lib/kantoor/paspoort/vakjes';
import { fout, wie } from '@/lib/kantoor/paspoort/wie';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET() {
    const ik = await wie();
    if (ik instanceof Response) return ik;
    try {
        const sb = createServiceSupabase();
        const [{ data: bieren, error }, { data: paspoorten, error: e2 }] = await Promise.all([
            sb.from('winkel_producten').select('id, naam, alcohol_pct, created_at').eq('organization_id', ik.orgId).eq('type', 'bier').eq('actief', true).order('created_at', { ascending: false }),
            sb.from('product_paspoort').select('product_id, vakjes, updated_at').eq('organization_id', ik.orgId),
        ]);
        if (error) throw new Error(error.message);
        if (e2) throw new Error(e2.message);
        const per = new Map((paspoorten ?? []).map((p) => [p.product_id as string, p.vakjes as Vakjes]));
        const lijst = (bieren ?? []).map((b) => {
            const v = per.get(b.id as string);
            const a = v?.alcohol;
            return {
                id: b.id, naam: b.naam, created_at: b.created_at,
                alcohol_winkel: b.alcohol_pct,
                alcohol_paspoort: a && a.status !== 'leeg' ? { status: a.status, waarde: a.waarde, bron: a.bron ?? null } : a ? { status: 'leeg', melding: a.melding ?? null } : null,
                heeftPaspoort: !!v,
                product: v ? tel(v, PRODUCT_VAKJES) : null,
                volledig: v ? productVolledig(v) : false,
            };
        });
        lijst.sort((x, y) => Number(x.alcohol_winkel !== null) - Number(y.alcohol_winkel !== null));
        return Response.json({ lijst });
    } catch (e) {
        return fout(e);
    }
}
