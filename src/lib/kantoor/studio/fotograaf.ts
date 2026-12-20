/**
 * De Fotograaf (Mathijs, 20 dec 2026: "een foto van 25 cent maakt niet uit als
 * hij maar top is"). Gemini Pro maakt de hele foto in één keer: de foto van de
 * leverancier + de vaste set als voorbeeld. Daarna leest Claude het etiket en
 * vergelijkt het met wat we verwachten. Fout? Opnieuw, hooguit drie keer.
 * Niets wordt opgeslagen of gepubliceerd: dat beslist Mathijs.
 */
import Anthropic from '@anthropic-ai/sdk';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import { maakMetBeelden } from './gemini';

/** Lege sets (zonder product), gemaakt uit Mathijs' voorbeeldfoto's van 20 dec. */
export const BIER_SETS = {
    'olijf-staal': 'studio/bier-set-olijf-staal-leeg.jpg',
    'olijf-hout': 'studio/bier-set-olijf-hout-leeg.jpg',
} as const;
/** De voorbeeldfoto's met het blik erop: alleen om de lege set uit te maken. */
export const BIER_VOORBEELD = {
    'olijf-staal': 'studio/bier-set-olijf-staal.jpg',
    'olijf-hout': 'studio/bier-set-olijf-hout.jpg',
} as const;

export const LEEG_PROMPT = `Remove the beer can completely from this photo, including its shadow and reflections, so only the empty studio set remains: the same wall, the same tabletop, the same light, the same camera angle. Extend the scene naturally to a portrait 2:3 frame (more wall above, more tabletop below). Keep it a real, unedited photograph. Nothing on the table.`;
export type BierSet = keyof typeof BIER_SETS;

export interface Verwacht {
    brouwerij: string;
    naam: string;
    stijl?: string | null;
    inhoudCl: number;
    verpakking: 'blik' | 'fles';
}

export function fotograafPrompt(v: Verwacht, correcties: string[] = []): string {
    return `Two images: (1) the supplier's product photo of a beer ${v.verpakking === 'blik' ? 'can' : 'bottle'}, (2) our empty studio set.

Make a new photograph of THIS exact ${v.verpakking === 'blik' ? 'can' : 'bottle'} from image 1, standing on the tabletop of the studio set in image 2: the same wall, the same tabletop, the same camera height and angle (slightly from above, so the round base sits on the tabletop), the same lens, the same soft light from the left, the same colours and the same natural shadow. Centre the product; it fills about 70% of the frame height.

The label must be an exact copy of image 1: same artwork, logo, colours and every word spelled exactly. This is the version for the Dutch market, so the volume on the label reads "${v.inhoudCl}cL" (not ounces or pints).

It must look like a real, unedited studio photograph: real ${v.verpakking === 'blik' ? 'aluminium' : 'glass'}, natural reflections, a few fine condensation drops, fine grain. No text added, no extra objects, no hands, no glass. Portrait 2:3.${correcties.length ? `

The previous attempt had these label errors, fix them: ${correcties.join(' ')} Draw every letter A with a pointed top and a crossbar so it can never be read as an R.` : ''}`;
}

export interface Keuring { goed: boolean; gelezen: string; fouten: string[] }

/** Claude leest het etiket en vergelijkt het. */
export async function keurEtiket(foto: Buffer, v: Verwacht, opties: { model?: string } = {}): Promise<Keuring> {
    const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
    const klein = await sharp(foto).resize({ height: 1600, withoutEnlargement: true }).jpeg({ quality: 90 }).toBuffer();
    // Uitvergroot: de onderste helft van het etiket, waar naam, stijl en inhoud staan.
    const m = await sharp(foto).metadata();
    const W = m.width ?? 1024, H = m.height ?? 1536;
    const zoom = await sharp(foto).extract({ left: Math.round(W * 0.2), top: Math.round(H * 0.5), width: Math.round(W * 0.6), height: Math.round(H * 0.4) })
        .resize({ width: 1500 }).jpeg({ quality: 92 }).toBuffer();
    const r = await anthropic.messages.create({
        model: opties.model ?? 'claude-sonnet-5-5',
        max_tokens: 1500,
        messages: [{
            role: 'user',
            content: [
                { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: klein.toString('base64') } },
                { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: zoom.toString('base64') } },
                { type: 'text', text: `This is a product photo for a shop (image 1) and an enlarged crop of the lower label (image 2). Read the large, readable text on the label exactly as printed, letter by letter (ignore tiny text on the side panel).

Expected: brewery "${v.brouwerij}", beer name "${v.naam}", volume "${v.inhoudCl}cL" (or "${v.inhoudCl} cl").

The style text on the label may differ from our shop data; just check it is spelled as real English words.

Check: is every large word spelled correctly? Look at every single letter in the enlarged crop. AI images often draw an A that looks like an R or a flat-topped A without crossbar ("HRZY", "INDIR", "STRRTA"): count that as an error. Do not autocorrect in your head: report what is actually drawn. Is the volume right? Does it look like a real photo without obvious AI defects (melted letters, warped can, extra objects)?

Answer ONLY with JSON: {"gelezen": "<the text you read>", "goed": true|false, "fouten": ["<short Dutch description of each problem>"]}` },
            ],
        }],
    });
    const tekst = r.content.map((c) => (c.type === 'text' ? c.text : '')).join('');
    const json = tekst.slice(tekst.indexOf('{'), tekst.lastIndexOf('}') + 1);
    try {
        const k = JSON.parse(json) as Keuring;
        return { goed: !!k.goed && !(k.fouten?.length), gelezen: k.gelezen ?? '', fouten: k.fouten ?? [] };
    } catch {
        return { goed: false, gelezen: tekst.slice(0, 300), fouten: ['keuring niet te lezen'] };
    }
}

export interface Poging { png: Buffer; keuring: Keuring }

export async function fotografeer(productFoto: Buffer, v: Verwacht, opties: { set?: BierSet; pogingen?: number } = {}): Promise<{ beste: Poging; pogingen: Poging[] }> {
    const set = await readFile(join(process.cwd(), 'public', BIER_SETS[opties.set ?? 'olijf-staal']));
    const product = await sharp(productFoto).jpeg({ quality: 95 }).toBuffer();
    const pogingen: Poging[] = [];
    for (let i = 0; i < (opties.pogingen ?? 3); i++) {
        const vorige = pogingen[pogingen.length - 1]?.keuring.fouten ?? [];
        const png = await maakMetBeelden([{ data: product, mime: 'image/jpeg' }, { data: set, mime: 'image/jpeg' }], fotograafPrompt(v, vorige));
        const keuring = await keurEtiket(png, v);
        pogingen.push({ png, keuring });
        if (keuring.goed) break;
    }
    return { beste: pogingen.find((p) => p.keuring.goed) ?? pogingen[pogingen.length - 1], pogingen };
}
