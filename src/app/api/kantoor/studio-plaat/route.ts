/**
 * GET /api/kantoor/studio-plaat?ondergrond=eik|leisteen|marmer&naam=…&cl=44
 *
 * Proef 20 dec 2026: Gemini tekent een nieuwe lege bierplaat op die ondergrond
 * (camera iets van boven), bewaart hem in brand-assets/studio/proef/, en zet er
 * het bier van Elings op. Met &plaat=<pad in brand-assets> wordt een bewaarde
 * plaat hergebruikt; met &alleen=plaat komt alleen de lege plaat terug.
 * &voet=0.78 zet de voet op 78% van de hoogte, &maxcm=30 maakt alles kleiner.
 * &set=olijf-eik|… tekent een studioset (zie SETS); &model= kiest het Gemini-model.
 * Kop X-Studio-Plaat: het pad van de plaat. Alleen voor een lid.
 */
import { NextRequest } from 'next/server';
import sharp from 'sharp';
import { createServerSupabase, createServiceSupabase } from '@/lib/supabase-server';
import { isKantoorLid } from '@/lib/kantoorLid';
import { elingsFetch, zoekBijElings } from '@/lib/kantoor/elings';
import { studiofotoVoorBier } from '@/lib/kantoor/studio/elings';
import { harmoniseer } from '@/lib/kantoor/studio/gemini';
import { ONDERGRONDEN, plaatPrompt, proefTemplate, SETS, setPrompt, type Ondergrond, type SetId } from '@/lib/kantoor/studio/templates';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 120;

export async function GET(req: NextRequest) {
    const sb = await createServerSupabase();
    const { data: { user } } = await sb.auth.getUser();
    if (!user) return Response.json({ error: 'unauthorized' }, { status: 401 });
    if (!(await isKantoorLid(sb, user))) return Response.json({ error: 'forbidden' }, { status: 403 });

    const q = req.nextUrl.searchParams;
    const set = q.get('set') as SetId | null;
    if (set && !(set in SETS)) return Response.json({ error: `set: ${Object.keys(SETS).join(', ')}` }, { status: 400 });
    const o = (set ? 'eik' : q.get('ondergrond')) as Ondergrond;
    if (!(o in ONDERGRONDEN)) return Response.json({ error: 'ondergrond: eik, leisteen of marmer' }, { status: 400 });
    const T = proefTemplate(o);
    // Waar de voet staat (deel van de hoogte) en hoe groot: om op het blad te mikken.
    const voet = Number(q.get('voet')), maxCm = Number(q.get('maxcm'));
    if (voet > 0.5 && voet < 0.98) { const px = (T.basis - T.top) / T.maxCm; T.basis = Math.round(voet * T.hoogte); T.top = Math.round(T.basis - px * T.maxCm); }
    if (maxCm >= 20 && maxCm <= 40) T.maxCm = maxCm;
    const admin = createServiceSupabase();

    try {
        let pad = q.get('plaat');
        let plaat: Buffer;
        if (pad) {
            const { data, error } = await admin.storage.from('brand-assets').download(pad);
            if (error || !data) return Response.json({ error: `plaat ${pad} niet gevonden` }, { status: 404 });
            plaat = Buffer.from(await data.arrayBuffer());
        } else {
            const ruw = await harmoniseer(null, set ? setPrompt(set) : plaatPrompt(o), { model: q.get('model') ?? undefined });
            plaat = await sharp(ruw).resize(T.breedte, T.hoogte, { fit: 'cover' }).png().toBuffer();
            pad = `studio/proef/${set ?? `bier-${o}`}-${Date.now()}.png`;
            await admin.storage.from('brand-assets').upload(pad, plaat, { contentType: 'image/png', upsert: false });
        }
        const kop = { 'content-type': 'image/png', 'x-studio-plaat': pad, 'cache-control': 'no-store' };
        if (q.get('alleen') === 'plaat') return new Response(new Uint8Array(plaat), { headers: kop });

        const naam = q.get('naam')?.trim() || 'In The Steep - DDH Strata';
        const cl = Number(q.get('cl') ?? '44');
        const p = await zoekBijElings(naam, elingsFetch(), { inhoudCl: cl });
        if (!p) return Response.json({ error: `"${naam}" niet gevonden bij Elings` }, { status: 404 });
        const u = await studiofotoVoorBier(p, cl, { template: T, plaat });
        return new Response(new Uint8Array(u.png), { headers: { ...kop, 'x-studio-stap': u.stap, 'x-studio-reden': encodeURIComponent(u.reden ?? '') } });
    } catch (e) {
        return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 422 });
    }
}
