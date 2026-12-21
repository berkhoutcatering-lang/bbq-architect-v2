/**
 * GET /api/kantoor/fotograaf?naam=In%20The%20Steep%20-%20DDH%20Strata&cl=44&set=olijf-staal
 *
 * Proef 20 dec 2026: zoekt het bier bij Elings, laat Gemini Pro de hele foto maken
 * in de vaste set, laat Claude het etiket keuren (hooguit drie pogingen) en geeft
 * de beste terug. Slaat niets op. Alleen ingelogd.
 * &leeg=1 maakt de lege set uit de voorbeeldfoto.
 * &regels=A|B|C: de vastgestelde etikettekst (bv. van het echte Europese blik).
 * Koppen: X-Keuring (goed/fout), X-Gelezen, X-Fouten, X-Pogingen.
 */
import { NextRequest } from 'next/server';
import sharp from 'sharp';
import { createServerSupabase, createServiceSupabase } from '@/lib/supabase-server';
import { elingsFetch, zoekBijElings } from '@/lib/kantoor/elings';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { BIER_SETS, BIER_VOORBEELD, fotografeer, LEEG_PROMPT, type BierSet } from '@/lib/kantoor/studio/fotograaf';
import { maakMetBeelden } from '@/lib/kantoor/studio/gemini';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 300;

const ETIKET_PROMPT = [
    'Image 1 is the front of a beer can label, already unwrapped flat from a product photo.',
    'Task: return the same label as clean, flat print artwork, as if the paper label were peeled off and scanned.',
    'Remove all lighting: no shading, no vignetting, no highlights, no reflections. The white paper is one even white.',
    'Remove the grey square shop watermark (a letter H with a wine glass) above the words IN THE STEEP, and fill that spot with the mountain photo and mist around it.',
    'Keep every letter, logo, the mountain photo and the black diagonal band exactly where they are, with the same size, font and spacing. Text stays exactly: "LEAVE THE LIFE BELOW", "OUTER RANGE", "FRENCH ALPS", "IN THE STEEP", "INDIA PALE ALE", "44cL".',
    'Make the text crisp and sharp. Keep the edges of the image exactly where they are. Do not add anything.',
].join(' ');

/** Proef 21 dec: elk uitgerold etiket schoon en plat, met de vastgestelde Europese tekst. */
function etiketPrompt(regels: string[], cl: string): string {
    return [
        'Image 1 is the front of a beer can design, unwrapped flat from a product render.',
        'Task: return the same design as clean, flat print artwork, as if the print were peeled off the can and scanned.',
        'Remove all lighting: no metallic shading bands, no highlights, no reflections, no vignetting. Every colour area is one even colour.',
        'Keep every element exactly where it is, with the same size, font, colour and spacing. Make all text crisp and sharp.',
        `The text on it reads exactly, top to bottom: ${regels.map((r) => `"${r}"`).join(', ')}.`,
        cl ? `This is the Dutch-market version: wherever Image 1 shows a volume in pints or ounces, it reads exactly "${cl}" instead, in the same font and place. No PINT and no OZ anywhere.` : '',
        'Keep the edges of the image exactly where they are. Do not add anything.',
    ].filter(Boolean).join(' ');
}

/** Proef 21 dec: de kale basisfles één keer echt laten ogen. Vorm en plek uit Blender, etiket komt er later met code op. */
const FLES_PROMPT = [
    'Transform Image 1 into a real professional studio product photograph. Image 1 is an exact 3D layout: keep the exact geometry.',
    'STRICT GEOMETRY: the bottle keeps exactly the same size, position, outline and shape of neck, shoulder and body. The camera, the wall and the steel table with its front edge stay exactly as in Image 1. Straight-on, perfectly horizontal.',
    'THE BOTTLE: a real 33 cl Belgian brown glass beer bottle, filled with golden beer up into the neck, with a black metal crown cap. No label at all: bare brown glass, no text, no logo, no paper anywhere.',
    'LIGHT: a large soft key light from the left outside the frame gives one long soft vertical highlight on the glass, a narrow rim light on the right edge, and warm light from behind glows through the glass and the beer.',
    'REALISM: a real soft contact shadow and a faint reflection of the bottle on the dark steel table, real glass thickness at the edges. The bottle is completely dry: no droplets, no condensation.',
    'Do not add anything else. No text anywhere.',
].join(' ');

const BLIK_NAAM: Record<string, string> = { '33': '33 cl standard', sleek: '33 cl sleek (slim and tall)', '44': '44 cl', '50': '50 cl' };
function basisPrompt(bestand: string): string {
    const [, blik = '44', afw = 'papier'] = bestand.replace(/\.jpg$/, '').split('-');
    let p = BASIS_PROMPT.replace('a real 44 cl aluminium beer can', `a real ${BLIK_NAAM[blik] ?? '44 cl'} aluminium beer can`);
    if (afw === 'bedrukt') {
        p = p.replace(/The body has a blank paper label:[^.]*\./, 'The whole body is printed aluminium: a plain white print with no text, no logo, no pattern, slightly glossy, with a faint metallic sheen in the highlights, exactly like a real printed craft beer can before the design is applied.')
            .replace(/The paper label has a real thin edge[^.]*\./, 'The white print stops cleanly where the neck starts and just above the bottom rim.')
            .replace('The white label band starts and ends at exactly the same height.', 'The white printed body starts and ends at exactly the same height.')
            .replace(/The label clearly shows that it is round:[^.]*\./, 'The body clearly shows that it is round: a soft vertical glossy highlight left of the centre, and it falls off to grey towards both sides, darkest on the right.');
    }
    return p;
}

/** Proef 21 dec: het kale basisblik één keer echt laten ogen. De vorm en plek komen uit Blender. */
const BASIS_PROMPT = [
    'Transform Image 1 into a real professional studio product photograph. Image 1 is an exact 3D layout: keep the exact geometry.',
    'STRICT GEOMETRY: the can keeps exactly the same size, position and outline. The white label band starts and ends at exactly the same height. The camera, the wall and the steel table with its front edge stay exactly as in Image 1. Straight-on, perfectly horizontal.',
    'THE CAN: a real 44 cl aluminium beer can. The body has a blank paper label: plain matte white paper with no text, no logo, no print, no pattern, no seam visible from the front. The neck, rim and the bottom are bare brushed aluminium with real reflections and fine detail.',
    'LIGHT: a large soft key light from the left outside the frame, a narrow rim light on the right edge, the warm glow on the wall stays. The label clearly shows that it is round: a soft vertical satin sheen left of the centre, and the paper falls off to grey towards both sides, darkest on the right.',
    'REALISM: a real soft contact shadow and a faint reflection of the can on the dark steel table. The can is completely dry: no droplets, no condensation. The paper label has a real thin edge where it meets the bare aluminium above and below, with a hair-thin shadow line under the top edge.',
    'Do not add anything else. No text anywhere.',
].join(' ');

export async function GET(req: NextRequest) {
    const sb = await createServerSupabase();
    const { data: { user } } = await sb.auth.getUser();
    if (!user) return Response.json({ error: 'unauthorized' }, { status: 401 });

    const q = req.nextUrl.searchParams;
    const naam = q.get('naam')?.trim() || 'In The Steep - DDH Strata';
    const cl = Number(q.get('cl') ?? '44');
    const set = (q.get('set') ?? 'olijf-staal') as BierSet;
    if (!(set in BIER_SETS)) return Response.json({ error: `set: ${Object.keys(BIER_SETS).join(', ')}` }, { status: 400 });

    // &leeg=1: maak de lege set uit de voorbeeldfoto (eenmalig; het resultaat gaat in public/studio/).
    if (q.get('leeg') === '1') {
        const vb = await readFile(join(process.cwd(), 'public', BIER_VOORBEELD[set]));
        const png = await maakMetBeelden([{ data: vb, mime: 'image/jpeg' }], LEEG_PROMPT);
        const pad = `studio/sets/${set}-leeg-${Date.now()}.png`;
        await createServiceSupabase().storage.from('brand-assets').upload(pad, png, { contentType: 'image/png' });
        return new Response(new Uint8Array(png), { headers: { 'content-type': 'image/png', 'cache-control': 'no-store', 'x-pad': pad } });
    }

    // &etiket=<bestand in public/studio/bron/>: proef 21 dec — het uitgerolde etiket schoon en plat (voor Blender).
    const etiket = q.get('etiket');
    if (etiket) {
        if (!/^[a-z0-9-]+\.jpg$/.test(etiket)) return Response.json({ error: 'etiket: bestandsnaam' }, { status: 400 });
        const bron = await readFile(join(process.cwd(), 'public', 'studio', 'bron', etiket));
        const fles = etiket.startsWith('basisfles-');
        const basis = etiket.startsWith('basis-') || fles;
        const regelsQ = q.get('regels');
        const prompt = fles ? FLES_PROMPT : basis ? basisPrompt(etiket) : regelsQ ? etiketPrompt(regelsQ.split('|'), q.get('cl') ?? '') : ETIKET_PROMPT;
        const verhouding = basis ? '2:3' : (q.get('vh') ?? '3:4');
        const png = await maakMetBeelden([{ data: bron, mime: 'image/jpeg' }], prompt, { verhouding, grootte: '2K', temperatuur: basis ? 0.25 : 0.2 });
        const pad = `studio/etiket/${etiket.replace(/\.jpg$/, '')}-${Date.now()}.png`;
        const { error: fout } = await createServiceSupabase().storage.from('brand-assets').upload(pad, png, { contentType: 'image/png' });
        if (fout) return Response.json({ error: `opslaan mislukt: ${fout.message}` }, { status: 500 });
        return new Response(new Uint8Array(png), { headers: { 'content-type': 'image/png', 'cache-control': 'no-store', 'x-pad': pad } });
    }

    const p = await zoekBijElings(naam, elingsFetch(), { inhoudCl: cl });
    if (!p?.fotoUrl) return Response.json({ error: `"${naam}" niet gevonden bij Elings` }, { status: 404 });
    if (p.verpakking !== 'blik' && p.verpakking !== 'fles') return Response.json({ error: 'geen blik of fles' }, { status: 422 });
    try {
        const bron = Buffer.from(await (await fetch(`${p.fotoUrl}${p.fotoUrl.includes('?') ? '&' : '?'}width=1600`)).arrayBuffer());
        const naamZonderBrouwerij = p.titel.replace(new RegExp(`^${p.brouwerij}\\s*[-–]?\\s*`, 'i'), '');
        const { beste, pogingen, maat, vul, etiket } = await fotografeer(bron, { brouwerij: p.brouwerij, naam: naamZonderBrouwerij, stijl: p.stijl, inhoudCl: cl, verpakking: p.verpakking }, { set, regels: q.get('regels')?.split('|').map((r) => r.trim()).filter(Boolean) });
        const e = (s: string) => encodeURIComponent(s);
        // Bewaren ter goedkeuring (nooit live): brand-assets/studio/bier/.
        const pad = `studio/bier/${p.handle}-${Date.now()}.jpg`;
        const jpg = await sharp(beste.png).jpeg({ quality: 92, mozjpeg: true }).toBuffer();
        const { error: fout } = await createServiceSupabase().storage.from('brand-assets').upload(pad, jpg, { contentType: 'image/jpeg' });
        if (fout) throw new Error(`opslaan mislukt: ${fout.message}`);
        return new Response(new Uint8Array(beste.png), {
            headers: {
                'content-type': 'image/png', 'cache-control': 'no-store',
                'x-keuring': beste.keuring.goed ? 'goed' : 'fout',
                'x-gelezen': e(beste.keuring.gelezen), 'x-fouten': e(beste.keuring.fouten.join(' · ')),
                'x-pogingen': String(pogingen.length), 'x-pad': pad, 'x-titel': e(p.titel),
                'x-maat': e(maat ? `${maat.naam} · vult ${Math.round((vul ?? 0) * 100)}%` : ''), 'x-soort': maat?.id ?? '', 'x-etiket': e((etiket ?? []).join(' | ')),
                'x-scores': e(JSON.stringify(beste.keuring.scores ?? {})),
            },
        });
    } catch (err) {
        return Response.json({ error: err instanceof Error ? err.message : String(err) }, { status: 422 });
    }
}

/**
 * POST /api/kantoor/fotograaf?goud=<soort>  (body: de foto)
 * Mathijs keurt een foto als gouden voorbeeld voor die soort verpakking.
 */
export async function POST(req: NextRequest) {
    const sb = await createServerSupabase();
    const { data: { user } } = await sb.auth.getUser();
    if (!user) return Response.json({ error: 'unauthorized' }, { status: 401 });
    const soort = req.nextUrl.searchParams.get('goud') ?? '';
    if (!/^[a-z0-9-]{3,30}$/.test(soort)) return Response.json({ error: 'soort ontbreekt' }, { status: 400 });
    const jpg = await sharp(Buffer.from(await req.arrayBuffer())).jpeg({ quality: 92, mozjpeg: true }).toBuffer();
    const pad = `studio/goud/${soort}.jpg`;
    const { error } = await createServiceSupabase().storage.from('brand-assets').upload(pad, jpg, { contentType: 'image/jpeg', upsert: true });
    if (error) return Response.json({ error: error.message }, { status: 500 });
    return Response.json({ pad });
}
