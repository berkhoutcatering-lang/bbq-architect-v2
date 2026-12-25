// GET /api/kantoor/factuur/[id]: het papier bij een gelezen factuur, uit de mail. Alleen voor de eigenaar.
// Hoort er een pdf bij een e-factuur, dan komt die: een xml-bestand is niet te lezen.
import { createHash } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { mailBijlagen } from '@/lib/kantoor/dossier/leveringServer';
import { maakGmail } from '@/lib/mail/gmailApi';
import { gmailToegang } from '@/lib/souschef/gmailServer';
import { createServerSupabase, createServiceSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
const fout = (error: string, status: number) => NextResponse.json({ error }, { status });

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    const { id } = await params;
    if (!/^[0-9a-f-]{36}$/i.test(id)) return fout('Onbekende factuur.', 400);
    const eigen = await createServerSupabase();
    const { data: { user } } = await eigen.auth.getUser();
    if (!user) return fout('Log opnieuw in.', 401);
    const { data: lid } = await eigen.from('organization_members').select('organization_id, role').eq('user_id', user.id).eq('status', 'active').order('created_at').limit(1).maybeSingle();
    if (lid?.role !== 'Admin') return fout('Alleen de eigenaar ziet de facturen.', 403);
    const org = lid.organization_id as string;

    const sb = createServiceSupabase();
    try {
        const { data: k } = await sb.from('kantoor_ketens').select('bron_id').eq('id', id).eq('organization_id', org).eq('soort', 'levering').eq('bron_type', 'kantoor_post').maybeSingle();
        const { data: post } = k ? await sb.from('kantoor_post').select('bericht_id, hash').eq('id', k.bron_id).eq('organization_id', org).maybeSingle() : { data: null };
        const gmailId = (post?.bericht_id as string | undefined)?.match(/^gmail:(.+)$/)?.[1];
        const { data: mail } = gmailId ? await sb.from('mail_berichten').select('user_id').eq('organization_id', org).eq('gmail_id', gmailId).limit(1).maybeSingle() : { data: null };
        if (!post || !gmailId || !mail) return fout('Deze factuur is niet meer in de mail te vinden.', 404);
        const t = await gmailToegang(sb, mail.user_id as string, org);
        if (t.ok === false) return fout('Koppel je Gmail opnieuw.', 401);
        const isPdf = (b: Buffer | null): b is Buffer => b !== null && b.subarray(0, 1024).includes('%PDF-');
        const bestanden = (await mailBijlagen(maakGmail(t.token), gmailId)).map((b) => b.bytes);
        const zelf = bestanden.find((b) => b && createHash('sha256').update(b).digest('hex') === post.hash) ?? null;
        const pdfs = bestanden.filter(isPdf);
        /* Zitten er meer pdf's bij een e-factuur, dan weten we niet welke erbij hoort. */
        const pdf = isPdf(zelf) ? zelf : pdfs.length === 1 ? pdfs[0] : null;
        if (!pdf) return fout('Hier is geen pdf van. Open de mail zelf.', 404);
        return new NextResponse(new Uint8Array(pdf), { headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': 'inline; filename="factuur.pdf"', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' } });
    } catch (e) {
        console.error('[kantoor/factuur]', e instanceof Error ? e.message : e);
        return fout('De factuur kon niet geladen worden.', 502);
    }
}
