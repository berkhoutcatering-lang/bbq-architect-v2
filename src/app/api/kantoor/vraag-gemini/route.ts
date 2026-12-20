/**
 * POST /api/kantoor/vraag-gemini  { vraag, model?, metBeelden? }
 * Mathijs, 20 dec: "vraag Gemini zelf hoe hij het wel voor elkaar kan krijgen".
 * Stuurt een vraag (en desgewenst de vaste studiobeelden van de proef) naar een
 * Gemini-tekstmodel en geeft het antwoord terug. Alleen ingelogd, slaat niets op.
 */
import { NextRequest } from 'next/server';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import { createServerSupabase } from '@/lib/supabase-server';
import { elingsFetch, zoekBijElings } from '@/lib/kantoor/elings';
import { BIER_SETS, BLIKKEN, maatSjabloon, vulling } from '@/lib/kantoor/studio/fotograaf';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 300;

export async function POST(req: NextRequest) {
    const sb = await createServerSupabase();
    const { data: { user } } = await sb.auth.getUser();
    if (!user) return Response.json({ error: 'unauthorized' }, { status: 401 });
    const { vraag, model, metBeelden } = (await req.json()) as { vraag: string; model?: string; metBeelden?: boolean };
    const parts: unknown[] = [{ text: vraag }];
    if (metBeelden) {
        const p = await zoekBijElings('In The Steep - DDH Strata', elingsFetch(), { inhoudCl: 44 });
        const bron = Buffer.from(await (await fetch(`${p!.fotoUrl}&width=1200`)).arrayBuffer());
        const set = await readFile(join(process.cwd(), 'public', BIER_SETS['olijf-staal']));
        const maat = BLIKKEN['standaard-44'];
        const masker = await maatSjabloon(set, maat, vulling({ verpakking: 'blik' }, maat), 'blik');
        const klein = (b: Buffer) => sharp(b).resize({ height: 1200, withoutEnlargement: true }).jpeg({ quality: 88 }).toBuffer();
        for (const [naam, b] of [['Image A: supplier product photo', bron], ['Image B: our empty studio set', set], ['Image C: the layout mask (white = where the can must stand, exact size)', masker]] as const) {
            parts.push({ text: naam }, { inline_data: { mime_type: 'image/jpeg', data: (await klein(b)).toString('base64') } });
        }
    }
    const m = model ?? 'gemini-3-pro';
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY ?? '' },
        body: JSON.stringify({ contents: [{ parts }] }),
    });
    const json = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[]; error?: { message: string } };
    if (!res.ok) return Response.json({ error: json.error?.message ?? res.status, model: m }, { status: 502 });
    return Response.json({ model: m, antwoord: json.candidates?.[0]?.content?.parts?.map((x) => x.text ?? '').join('') ?? '' });
}
