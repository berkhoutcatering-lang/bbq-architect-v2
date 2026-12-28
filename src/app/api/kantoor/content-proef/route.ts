/**
 * GET /api/kantoor/content-proef
 *
 * Proef van Content (20 dec 2026): de test-levering (2 bieren van De Meteoor)
 * door alle zes makers en de reviewer. Alleen voor een lid. Geeft een overzicht
 * terug; zet niets live.
 *
 *   ?echt=1     quiz en post met één echte Claude-aanroep elk (anders opgenomen, gratis)
 *   ?opslaan=1  de concepten in kantoor_concepten zetten (levering "proef-content")
 *   ?bestand=post-1.png | schapkaartjes.pdf | kaartje-test-kessemus.png  dat bestand teruggeven
 */
import { NextRequest } from 'next/server';
import { createServerSupabase, createServiceSupabase } from '@/lib/supabase-server';
import { isKantoorLid } from '@/lib/kantoorLid';
import { bewaarLevering } from '@/lib/kantoor/content/conceptenServer';
import { maakLevering } from '@/lib/kantoor/content/ketting';
import { opgenomenClaude } from '@/lib/kantoor/content/opgenomen';
import { claudeAanroep } from '@/lib/kantoor/content/quiz';
import { TESTLEVERING } from '@/lib/kantoor/content/testlevering';
import { testfoto } from '@/lib/kantoor/content/testfoto';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 120;

export async function GET(req: NextRequest) {
    const sb = await createServerSupabase();
    const { data: { user } } = await sb.auth.getUser();
    if (!user) return Response.json({ error: 'unauthorized' }, { status: 401 });
    if (!(await isKantoorLid(sb, user))) return Response.json({ error: 'forbidden' }, { status: 403 });
    const q = req.nextUrl.searchParams;

    const uitslag = await maakLevering(TESTLEVERING, {
        vraagClaude: q.get('echt') === '1' ? claudeAanroep() : opgenomenClaude,
        laadFoto: async (pad) => {
            const p = TESTLEVERING.find((x) => x.foto.waarde?.pad === pad);
            if (!p) throw new Error(`geen testfoto voor ${pad}`);
            return testfoto(p.naam.waarde!, p.verpakking.waarde!);
        },
    });

    const gevraagd = q.get('bestand');
    if (gevraagd) {
        const b = uitslag.concepten.flatMap((c) => c.bestanden).find((x) => x.naam === gevraagd);
        if (!b) return Response.json({ error: `geen bestand ${gevraagd}` }, { status: 404 });
        return new Response(new Uint8Array(b.bytes), { headers: { 'content-type': b.mime, 'cache-control': 'no-store' } });
    }

    let opgeslagen = null;
    if (q.get('opslaan') === '1') {
        const { data: lid } = await sb.from('organization_members').select('organization_id').eq('user_id', user.id).eq('status', 'active').limit(1).maybeSingle();
        if (!lid?.organization_id) return Response.json({ error: 'geen organisatie' }, { status: 400 });
        opgeslagen = await bewaarLevering(createServiceSupabase(), { organizationId: lid.organization_id, leveringSleutel: 'proef-content' }, uitslag);
    }

    return Response.json({
        ok: uitslag.review.length === 0,
        review: uitslag.review,
        overgeslagen: uitslag.overgeslagen,
        opgeslagen,
        concepten: uitslag.concepten.map((c) => ({
            soort: c.soort, product: c.product_sleutel, titel: c.titel, opmerkingen: c.opmerkingen,
            bestanden: c.bestanden.map((b) => b.naam), ai: c.ai, inhoud: c.inhoud,
        })),
    });
}
