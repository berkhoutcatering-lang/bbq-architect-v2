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
import { knipProduct } from '../studiofoto';

/**
 * Echte blikmaten (Ardagh/Visy-specificaties, 20 dec 2026). Mathijs: een klein blik
 * is laag, een groot blik hoog, en een sleek blik (Mangofeber) is smal en hoog,
 * lager dan 44 cl maar hoger dan een gewoon 33 cl blik.
 */
export const BLIKKEN = {
    'slim-25': { naam: '25 cl slim can', cl: 25, hoogteMm: 134, diameterMm: 53 },
    'standaard-33': { naam: '33 cl standard can', cl: 33, hoogteMm: 115, diameterMm: 66 },
    'sleek-33': { naam: '33 cl sleek can (tall and slim)', cl: 33, hoogteMm: 145, diameterMm: 58 },
    'standaard-44': { naam: '44 cl standard can (tall)', cl: 44, hoogteMm: 150, diameterMm: 66 },
    'standaard-50': { naam: '50 cl standard can (tallest)', cl: 50, hoogteMm: 168, diameterMm: 66 },
} as const;
export type Blik = (typeof BLIKKEN)[keyof typeof BLIKKEN];

/** Welk blik: uit de inhoud en de verhouding hoogte/breedte op de foto van de leverancier. */
export function welkBlik(cl: number, verhouding: number | null): Blik {
    if (cl <= 25) return BLIKKEN['slim-25'];
    if (cl <= 35) return verhouding && verhouding > 2.1 ? BLIKKEN['sleek-33'] : BLIKKEN['standaard-33'];
    if (cl <= 45) return BLIKKEN['standaard-44'];
    return BLIKKEN['standaard-50'];
}

/** Hoeveel mm hoogte het beeld laat zien op de plek van het product (vaste camera). */
export const BEELD_MM = 240;
export function doelDeel(b: Blik): number { return b.hoogteMm / BEELD_MM; }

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

export function fotograafPrompt(v: Verwacht, correcties: string[] = [], blik?: Blik): string {
    const maat = blik ? `

SIZE (important, all products in our shop are shot at the same camera distance): this is a ${blik.naam}, ${blik.hoogteMm} mm tall and ${blik.diameterMm} mm wide. At the product, the frame shows ${BEELD_MM} mm of height. So the can is exactly ${Math.round(doelDeel(blik) * 100)}% of the frame height: its base stands on the tabletop at about 82% from the top of the frame, its top edge at about ${Math.round((0.82 - doelDeel(blik)) * 100)}% from the top. Keep its real proportions (height ${(blik.hoogteMm / blik.diameterMm).toFixed(2)} × its width). Do not enlarge it to fill the frame.` : '';
    return `Two images: (1) the supplier's product photo of a beer ${v.verpakking === 'blik' ? 'can' : 'bottle'}, (2) our empty studio set.

Make a new photograph of THIS exact ${v.verpakking === 'blik' ? 'can' : 'bottle'} from image 1, standing on the tabletop of the studio set in image 2: the same wall, the same tabletop, the same camera height and angle (slightly from above, so the round base sits on the tabletop), the same lens, the same soft light from the left, the same colours and the same natural shadow. Centre the product.

The label must be an exact copy of image 1: same artwork, logo, colours and every word spelled exactly. This is the version for the Dutch market, so the volume on the label reads "${v.inhoudCl}cL" (not ounces or pints).

It must look like a real, unedited studio photograph: real ${v.verpakking === 'blik' ? 'aluminium' : 'glass'}, natural reflections, a few fine condensation drops, fine grain. No text added, no extra objects, no hands, no glass. Portrait 2:3.${maat}${correcties.length ? `

The previous attempt had these errors, fix them: ${correcties.join(' ')} Draw every letter A with a pointed top and a crossbar so it can never be read as an R.` : ''}`;
}

export interface Keuring { goed: boolean; gelezen: string; fouten: string[]; deel?: number }

/** Claude leest het etiket en vergelijkt het. */
export async function keurEtiket(foto: Buffer, v: Verwacht, opties: { model?: string; doel?: number } = {}): Promise<Keuring> {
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

Also measure in image 1 where the product is: the y of its top edge (lid/cap) and of its base, each as a fraction of the image height (0 = top, 1 = bottom), as precisely as you can.

Answer ONLY with JSON: {"gelezen": "<the text you read>", "goed": true|false, "fouten": ["<short Dutch description of each problem>"], "boven": <0-1>, "onder": <0-1>}` },
            ],
        }],
    });
    const tekst = r.content.map((c) => (c.type === 'text' ? c.text : '')).join('');
    const json = tekst.slice(tekst.indexOf('{'), tekst.lastIndexOf('}') + 1);
    try {
        const k = JSON.parse(json) as Keuring & { boven?: number; onder?: number };
        const fouten = [...(k.fouten ?? [])];
        const deel = typeof k.boven === 'number' && typeof k.onder === 'number' ? k.onder - k.boven : undefined;
        if (opties.doel && deel && Math.abs(deel - opties.doel) / opties.doel > 0.1) {
            fouten.push(`The product is ${Math.round(deel * 100)}% of the frame height but must be ${Math.round(opties.doel * 100)}%: make it ${deel > opties.doel ? 'smaller' : 'larger'}.`);
        }
        return { goed: !!k.goed && !fouten.length, gelezen: k.gelezen ?? '', fouten, deel };
    } catch {
        return { goed: false, gelezen: tekst.slice(0, 300), fouten: ['keuring niet te lezen'] };
    }
}

export interface Poging { png: Buffer; keuring: Keuring }

export async function fotografeer(productFoto: Buffer, v: Verwacht, opties: { set?: BierSet; pogingen?: number } = {}): Promise<{ beste: Poging; pogingen: Poging[]; blik?: Blik }> {
    const set = await readFile(join(process.cwd(), 'public', BIER_SETS[opties.set ?? 'olijf-staal']));
    const product = await sharp(productFoto).jpeg({ quality: 95 }).toBuffer();
    const uit = v.verpakking === 'blik' ? await knipProduct(productFoto).catch(() => null) : null;
    const blik = v.verpakking === 'blik' ? welkBlik(v.inhoudCl, uit ? uit.hoogte / uit.breedte : null) : undefined;
    const pogingen: Poging[] = [];
    for (let i = 0; i < (opties.pogingen ?? 3); i++) {
        const vorige = pogingen[pogingen.length - 1]?.keuring.fouten ?? [];
        const png = await maakMetBeelden([{ data: product, mime: 'image/jpeg' }, { data: set, mime: 'image/jpeg' }], fotograafPrompt(v, vorige, blik));
        const keuring = await keurEtiket(png, v, { doel: blik ? doelDeel(blik) : undefined });
        pogingen.push({ png, keuring });
        if (keuring.goed) break;
    }
    return { beste: pogingen.find((p) => p.keuring.goed) ?? pogingen[pogingen.length - 1], pogingen, blik };
}
