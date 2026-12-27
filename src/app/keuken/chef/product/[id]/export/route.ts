import JSZip from 'jszip';
import { dossierLeesbaar, maakDossier, metingenCsv } from '@/lib/chef/export';
import { laadBeweringen, laadChef, laadPassages, laadSleutel, mijnOrg } from '@/lib/chef/laden';
import { createServerSupabase } from '@/lib/supabase-server';

export const dynamic = 'force-dynamic';

/** Het hele dossier van één product als zip. Lukt een deel niet, dan komt er geen half bestand. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
    const { id } = await params;
    const zeg = (tekst: string, status: number) => new Response(tekst, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
    try {
        const sb = await createServerSupabase();
        const wie = await mijnOrg(sb);
        if (!wie) return zeg('Je bent niet ingelogd.', 401);
        const data = await laadChef(sb, wie.orgId);
        const product = data.producten.find((p) => p.id === id);
        if (!product) return zeg('Dit product is niet gevonden.', 404);
        const klaar = data.proeven.filter((p) => p.product_id === id && (p.status === 'onthuld' || p.status === 'besloten'));
        const [beweringen, ...sleutels] = await Promise.all([laadBeweringen(sb, wie.orgId, id), ...klaar.map((p) => laadSleutel(sb, p.id))]);
        const passages = await laadPassages(sb, wie.orgId, [...new Set(beweringen.map((b) => b.passage_id))]);
        const d = maakDossier(data, product, beweringen, passages, Object.fromEntries(klaar.map((p, i) => [p.id, sleutels[i]])), new Date().toISOString());
        const zip = new JSZip();
        zip.file('dossier.md', dossierLeesbaar(d)); zip.file('metingen.csv', metingenCsv(d)); zip.file('dossier.json', JSON.stringify(d, null, 2));
        const naam = product.naam.normalize('NFD').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase() || 'product';
        return new Response(await zip.generateAsync({ type: 'arraybuffer', compression: 'DEFLATE' }), { headers: { 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="chef-${naam}-${d.gemaakt_op.slice(0, 10)}.zip"`, 'Cache-Control': 'no-store' } });
    } catch (e) {
        console.error('[chef] export', e instanceof Error ? e.message : e);
        return zeg('Downloaden lukte niet. Probeer het nog eens.', 500);
    }
}
