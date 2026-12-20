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
    'slim-25': { id: 'slim-25', naam: '25 cl slim can', cl: 25, hoogteMm: 134, diameterMm: 53 },
    'standaard-33': { id: 'standaard-33', naam: '33 cl standard can', cl: 33, hoogteMm: 115, diameterMm: 66 },
    'sleek-33': { id: 'sleek-33', naam: '33 cl sleek can (tall and slim)', cl: 33, hoogteMm: 145, diameterMm: 58 },
    'standaard-44': { id: 'standaard-44', naam: '44 cl standard can (tall)', cl: 44, hoogteMm: 150, diameterMm: 66 },
    'standaard-50': { id: 'standaard-50', naam: '50 cl standard can (tallest)', cl: 50, hoogteMm: 168, diameterMm: 66 },
} as const;
export interface Blik { id: string; naam: string; cl: number; hoogteMm: number; diameterMm: number }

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

/** Flessen: eigen schaal (een flesje van 23 cm past anders niet naast een blik in beeld). */
export const FLESSEN = {
    'fles-33': { id: 'fles-33', naam: '33 cl beer bottle', cl: 33, hoogteMm: 230, diameterMm: 62 },
    'fles-50': { id: 'fles-50', naam: '50 cl beer bottle', cl: 50, hoogteMm: 250, diameterMm: 70 },
    'fles-75': { id: 'fles-75', naam: '75 cl beer bottle', cl: 75, hoogteMm: 300, diameterMm: 80 },
} as const;
/** Mathijs, 20 dec: "het flesje is nog een beetje ver weg" → 33 cl fles vult 72% (was 64%). */
export const BEELD_FLES_MM = 320;
/** Bovenrand nooit hoger dan 4% van boven (voet op 82%). */
export const MAX_VULLING = 0.78;
export function welkeFles(cl: number): Blik { return cl <= 40 ? FLESSEN['fles-33'] : cl <= 55 ? FLESSEN['fles-50'] : FLESSEN['fles-75']; }

/**
 * Procenten (Mathijs, 20 dec: "procentueel kijken, hoeveel % vult een blikje van 33cl").
 * Elk product van dezelfde soort vult precies hetzelfde deel van de hoogte, en de voet
 * staat altijd op 82% van boven. De code knipt dat exact bij, Gemini hoeft het niet te raken.
 */
export const VOET_OP = 0.82;
export function vulling(v: { verpakking: 'blik' | 'fles' }, b: Blik): number {
    return Math.min(MAX_VULLING, v.verpakking === 'blik' ? b.hoogteMm / BEELD_MM : b.hoogteMm / BEELD_FLES_MM);
}

/** De Keurmeester: de grenzen waar een foto aan moet voldoen (procenten en scores 0–100). */
export const KEUR_REGELS = {
    leesbaarheidMin: 85,
    druppelsOpEtiketMaxPct: 3,
    glansOpTekstMaxPct: 5,
    echtheidMin: 80,
    maatAfwijkingMaxPct: 3,
} as const;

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

/**
 * De receptkaart (20 dec, na Google's eigen prompting-gidsen voor Nano Banana Pro):
 * beginnen met een werkwoord, elk beeld een rol bij nummer, bewerken in plaats van
 * opnieuw maken (de set blijft staan), hele zinnen, het doel noemen, positief formuleren,
 * de etikettekst letterlijk tussen aanhalingstekens.
 */
export function fotograafPrompt(v: Verwacht, maat: Blik, etiket: string[], metGoud = false): string {
    const ding = v.verpakking === 'blik' ? 'can' : 'bottle';
    const materiaal = v.verpakking === 'blik' ? 'aluminium' : 'glass';
    const tekst = etiket.length ? etiket.map((t) => `"${t}"`).join(', ') : `"${v.naam}", "${v.inhoudCl}cL"`;
    return `Edit Image 2: place the beer ${ding} from Image 1 on the tabletop of this studio set, as a real product photograph.

The images and their roles:
- Image 1 is the product. It defines the ${ding}'s exact shape, colours, artwork and label.
- Image 2 is our empty studio set. This is the photo you are editing.
- Image 3 is the composition template, with exactly the same framing as Image 2. The white shape marks exactly where the ${ding} stands and exactly how big it is.${metGoud ? `
- Image 4 is an approved photo from the same series, of another product with exactly the same packaging size. Copy its composition exactly: the product in your photo has the same height, the same width and stands on the same spot as the product in Image 4. Also match its light, shadow, colours and the amount of condensation. Its label is not relevant: the label comes from Image 1.` : ''}

What changes: the ${ding} from Image 1 now stands on the tabletop of Image 2, filling exactly the white shape of Image 3: the same height, the same width, its base exactly on the bottom edge of the shape. It is a ${maat.naam}, ${maat.hoogteMm} mm tall and ${maat.diameterMm} mm wide. It casts a soft natural shadow on the tabletop that matches the light of the set.

What stays exactly the same: everything else in Image 2. The same framing and crop, the same camera height and angle, the same wall, the same tabletop with its edges at exactly the same height, the same light and colours. The wall and the tabletop around the product stay clean and empty.

The label is identical to Image 1, with the same lettering and every word spelled exactly as printed: ${tekst}. It is the Dutch-market version, so the volume reads "${v.inhoudCl}cL". All printed text is crisp, sharp and easy to read, evenly lit by the soft light from the left, with the reflections falling on the bare ${materiaal} instead of on the text.

The ${materiaal} looks real, with natural reflections and fine grain. A few small condensation drops sit on the bare ${materiaal} ${v.verpakking === 'blik' ? 'near the top and bottom rim' : 'of the neck and shoulder'}; the printed label stays dry and clear.

This photo is for a webshop catalogue in which every product photo stands next to the others and must line up exactly: same set, same camera, same spot on the tabletop. Portrait 2:3.`;
}

/** Bijsturen: een kleine bewerking op de foto die er al ligt, in plaats van opnieuw beginnen. */
export function bijstuurPrompt(v: Verwacht, fouten: string[], etiket: string[]): string {
    const ding = v.verpakking === 'blik' ? 'can' : 'bottle';
    const tekst = etiket.length ? ` The label text reads exactly: ${etiket.map((t) => `"${t}"`).join(', ')}.` : '';
    return `Edit Image 1 (our product photo). Make only these changes:
${fouten.map((f) => `- ${f}`).join('\n')}

Keep everything else exactly the same: the framing, the wall, the tabletop and its edges, the light, the shadow and the ${ding} itself. Image 2 is the original product for reference: the label stays identical to it.${tekst} Portrait 2:3.`;
}

/** Claude leest vooraf de grote tekst op het etiket van de leveranciersfoto. */
export async function leesEtiket(foto: Buffer): Promise<string[]> {
    const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
    const jpg = await sharp(foto).resize({ height: 1400, withoutEnlargement: true }).jpeg({ quality: 92 }).toBuffer();
    const r = await anthropic.messages.create({
        model: 'claude-sonnet-5-5',
        max_tokens: 400,
        messages: [{ role: 'user', content: [
            { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: jpg.toString('base64') } },
            { type: 'text', text: 'List the large, clearly readable text lines on the front of this product label, exactly as printed (same capitals), top to bottom. Leave out tiny print, ounces/pints and legal text. Answer ONLY with a JSON array of strings.' },
        ] }],
    });
    const t = r.content.map((c) => (c.type === 'text' ? c.text : '')).join('');
    try { const a = JSON.parse(t.slice(t.indexOf('['), t.lastIndexOf(']') + 1)) as unknown; return Array.isArray(a) ? a.filter((x): x is string => typeof x === 'string' && !/\b(oz|pint)\b/i.test(x)).slice(0, 8) : []; } catch { return []; }
}

export interface Keuring {
    goed: boolean; gelezen: string; fouten: string[];
    scores?: { leesbaarheid: number; druppels: number; glans: number; echtheid: number; maat?: number };
}

interface Meting { boven: number; onder: number; links: number; rechts: number }

/** De Keurmeester (Claude): leest het etiket, geeft scores in procenten en meet waar het product staat. */
export async function keurmeester(foto: Buffer, v: Verwacht, opties: { model?: string } = {}): Promise<{ keuring: Keuring; meting: Meting | null }> {
    const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
    const klein = await sharp(foto).resize({ height: 1600, withoutEnlargement: true }).jpeg({ quality: 90 }).toBuffer();
    const m = await sharp(foto).metadata();
    const W = m.width ?? 1024, H = m.height ?? 1536;
    const zoom = await sharp(foto).extract({ left: Math.round(W * 0.2), top: Math.round(H * 0.3), width: Math.round(W * 0.6), height: Math.round(H * 0.6) })
        .resize({ width: 1500 }).jpeg({ quality: 92 }).toBuffer();
    const R = KEUR_REGELS;
    const r = await anthropic.messages.create({
        model: opties.model ?? 'claude-sonnet-5-5',
        max_tokens: 1500,
        messages: [{
            role: 'user',
            content: [
                { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: klein.toString('base64') } },
                { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: zoom.toString('base64') } },
                { type: 'text', text: `You are the quality inspector for product photos of a craft beer shop. Image 1: the photo. Image 2: an enlarged crop of the product.

Expected label: brewery "${v.brouwerij}", beer name "${v.naam}", volume "${v.inhoudCl}cL" (or "${v.inhoudCl} cl"). The style text may differ from our data; it only has to be correctly spelled real words. Ignore tiny text on the side panel.

1. Read the large text exactly as drawn, letter by letter. AI images often draw an A like an R ("HRZY", "INDIR"): that is an error. Do not autocorrect in your head.
2. Score in whole numbers:
   - leesbaarheid 0–100: how crisp and easy to read ALL large text and the logo are (100 = perfect; lower for glare, blur, low contrast, drops over letters).
   - druppels: percentage of the label surface covered by condensation drops (0–100).
   - glans: percentage of the large text/logo washed out by light reflection or glare (0–100).
   - echtheid 0–100: how much it looks like a real unedited studio photo (lower for melted letters, warped shape, plastic look, CGI look, wrong perspective).
3. Is there ANY dashed line, white outline, guide line or contour around or near the product (a leftover drawing aid)? That is a serious error.
4. Measure in image 1 the product's bounding box as fractions of the image (0 = top/left, 1 = bottom/right): boven (top of lid/cap), onder (lowest point of the base), links, rechts. Be precise.

Answer ONLY with JSON: {"gelezen": "...", "spelling_goed": true|false, "spelfouten": ["<Dutch>"], "leesbaarheid": n, "druppels": n, "glans": n, "echtheid": n, "hulplijn": true|false, "boven": f, "onder": f, "links": f, "rechts": f}` },
            ],
        }],
    });
    const tekst = r.content.map((c) => (c.type === 'text' ? c.text : '')).join('');
    try {
        const k = JSON.parse(tekst.slice(tekst.indexOf('{'), tekst.lastIndexOf('}') + 1)) as {
            gelezen?: string; spelling_goed?: boolean; spelfouten?: string[]; leesbaarheid?: number; druppels?: number; glans?: number; echtheid?: number; hulplijn?: boolean;
            boven?: number; onder?: number; links?: number; rechts?: number;
        };
        const fouten: string[] = [];
        if (!k.spelling_goed || k.spelfouten?.length) fouten.push(...(k.spelfouten?.length ? k.spelfouten : ['spelfout op het etiket']));
        const sc = { leesbaarheid: k.leesbaarheid ?? 0, druppels: k.druppels ?? 100, glans: k.glans ?? 100, echtheid: k.echtheid ?? 0 };
        if (sc.leesbaarheid < R.leesbaarheidMin) fouten.push(`Text not crisp enough (readability ${sc.leesbaarheid}/100, needs ${R.leesbaarheidMin}): make all label text sharp and evenly lit.`);
        if (sc.druppels > R.druppelsOpEtiketMaxPct) fouten.push(`Too many drops (${sc.druppels}% of the label, max ${R.druppelsOpEtiketMaxPct}%): far fewer drops, none on the text.`);
        if (sc.glans > R.glansOpTekstMaxPct) fouten.push(`Glare over the text (${sc.glans}%, max ${R.glansOpTekstMaxPct}%): no reflection or hotspot over any letters.`);
        if (k.hulplijn) fouten.push('A dashed white outline is still visible around the product: the outline from image 2 is only a guide and must be completely gone.');
        if (sc.echtheid < R.echtheidMin) fouten.push(`Looks too artificial (${sc.echtheid}/100): make it look like a real unedited studio photo.`);
        const meting = [k.boven, k.onder, k.links, k.rechts].every((x) => typeof x === 'number')
            ? { boven: k.boven!, onder: k.onder!, links: k.links!, rechts: k.rechts! } : null;
        if (!meting) fouten.push('meting ontbreekt');
        return { keuring: { goed: !fouten.length, gelezen: k.gelezen ?? '', fouten, scores: sc }, meting };
    } catch {
        return { keuring: { goed: false, gelezen: tekst.slice(0, 300), fouten: ['keuring niet te lezen'] }, meting: null };
    }
}

/**
 * Zoekt een rand precies: in een smalle band midden over het product de rij met
 * de grootste helderheidssprong, binnen ±3% van wat de Keurmeester schatte.
 */
async function verfijnRand(foto: Buffer, schatting: number, m: Meting): Promise<number> {
    const { data, info } = await sharp(foto).greyscale().raw().toBuffer({ resolveWithObject: true });
    const W = info.width, H = info.height;
    const cx = ((m.links + m.rechts) / 2) * W, half = Math.max(4, ((m.rechts - m.links) / 2) * W * 0.4);
    const x0 = Math.max(0, Math.round(cx - half)), x1 = Math.min(W - 1, Math.round(cx + half));
    const y0 = Math.max(2, Math.round((schatting - 0.03) * H)), y1 = Math.min(H - 3, Math.round((schatting + 0.03) * H));
    let beste = Math.round(schatting * H), max = -1;
    for (let y = y0; y <= y1; y++) {
        let som = 0;
        for (let x = x0; x <= x1; x++) som += Math.abs(data[(y + 2) * W + x] - data[(y - 2) * W + x]);
        if (som > max) { max = som; beste = y; }
    }
    return beste / H;
}

/** Knipt de foto zo bij dat het product precies `vul` van de hoogte vult en de voet op VOET_OP staat. */
export async function zetOpMaat(foto: Buffer, m: Meting, vul: number): Promise<{ png: Buffer; gelukt: boolean; reden?: string }> {
    const meta = await sharp(foto).metadata();
    const W = meta.width!, H = meta.height!;
    const boven = (await verfijnRand(foto, m.boven, m)) * H, onder = (await verfijnRand(foto, m.onder, m)) * H;
    const hp = onder - boven;
    const Hc = Math.round(hp / vul), Wc = Math.round((Hc * 2) / 3);
    if (Hc > H || Wc > W) return { png: foto, gelukt: false, reden: `The product is too large in the frame: make it clearly smaller (about ${Math.round(vul * 80)}% of the frame height).` };
    const cx = ((m.links + m.rechts) / 2) * W;
    let top = Math.round(onder - VOET_OP * Hc), left = Math.round(cx - Wc / 2);
    top = Math.min(Math.max(0, top), H - Hc); left = Math.min(Math.max(0, left), W - Wc);
    const png = await sharp(foto).extract({ left, top, width: Wc, height: Hc }).resize(1600, 2400, { kernel: 'lanczos3' }).png().toBuffer();
    return { png, gelukt: true };
}

/**
 * Het maatsjabloon (Mathijs, 20 dec: "vooraf bouwen, daarna laten keuren"): op de lege
 * set tekent de code een vage witte omtrek van het product op de exacte maat en plek.
 * Gemini zet het product precies daarin. Iets kleiner (92%) dan het doel, zodat de code
 * daarna altijd exact kan bijknippen.
 */
export const SJABLOON_SCHAAL = 1;
export async function maatSjabloon(set: Buffer, maat: Blik, vul: number, verpakking: 'blik' | 'fles'): Promise<Buffer> {
    const meta = await sharp(set).metadata();
    const W = meta.width!, H = meta.height!;
    const h = H * vul * SJABLOON_SCHAAL, b = h * (maat.diameterMm / maat.hoogteMm);
    const x = (W - b) / 2, onder = H * VOET_OP, y = onder - h;
    let vorm: string;
    if (verpakking === 'blik') {
        const r = b * 0.08;
        vorm = `<rect x="${x}" y="${y}" width="${b}" height="${h}" rx="${r}" ry="${r}"/>`;
    } else {
        // Fles: lijf 62% van de hoogte, schouder 13%, hals 25% (hals 36% van de breedte).
        const lijf = h * 0.62, sch = h * 0.13, hb = b * 0.36, cx = W / 2;
        const yl = onder - lijf, ys = yl - sch;
        vorm = `<path d="M ${x} ${onder} L ${x} ${yl} C ${x} ${yl - sch * 0.6} ${cx - hb / 2} ${ys + sch * 0.3} ${cx - hb / 2} ${ys} L ${cx - hb / 2} ${y} L ${cx + hb / 2} ${y} L ${cx + hb / 2} ${ys} C ${cx + hb / 2} ${ys + sch * 0.3} ${x + b} ${yl - sch * 0.6} ${x + b} ${yl} L ${x + b} ${onder} Z"/>`;
    }
    // Een los maskerbeeld (zwart, product wit) in plaats van een lijn in de set:
    // een getekende lijn neemt Gemini soms mee in de foto (La Corne, 20 dec).
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect width="${W}" height="${H}" fill="#000"/><g fill="#fff">${vorm}</g></svg>`;
    return sharp(Buffer.from(svg)).jpeg({ quality: 93 }).toBuffer();
}

/**
 * Gouden voorbeelden (Mathijs keurde ze op 20 dec): per soort verpakking één foto in
 * brand-assets/studio/goud/<id>.jpg. Gaat bij elke nieuwe foto mee als beeld 3.
 */
export const GOUD_MAP = 'studio/goud';
export async function haalGoud(id: string): Promise<Buffer | null> {
    const url = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/brand-assets/${GOUD_MAP}/${id}.jpg`;
    const r = await fetch(url, { cache: 'no-store' }).catch(() => null);
    return r?.ok ? Buffer.from(await r.arrayBuffer()) : null;
}

/**
 * De plank ligt vast (Mathijs, 20 dec: "de ondergrond moet op elke foto even hoog").
 * De code zoekt twee lijnen: de achterkant van het blad (muur → blad) en de voorrand.
 * Midden (waar het product staat) telt niet mee.
 */
export interface Lijnen { achter: number; voor: number }
export async function tafelLijnen(foto: Buffer, verwacht?: Lijnen): Promise<Lijnen> {
    const B = 400;
    const { data, info } = await sharp(foto).greyscale().resize({ width: B }).raw().toBuffer({ resolveWithObject: true });
    const w = info.width, h = info.height;
    const prof = new Float64Array(h);
    for (let y = 2; y < h - 2; y++) {
        let som = 0, n = 0;
        for (let x = 0; x < w; x++) {
            if (x > w * 0.3 && x < w * 0.7) continue;
            som += Math.abs(data[(y + 2) * w + x] - data[(y - 2) * w + x]); n++;
        }
        prof[y] = som / n;
    }
    const glad = (y: number) => (prof[y - 1] + prof[y] + prof[y + 1]) / 3;
    const piek = (van: number, tot: number) => {
        let by = Math.round(van * h), bv = -1;
        for (let y = Math.max(3, Math.round(van * h)); y <= Math.min(h - 4, Math.round(tot * h)); y++) { const g = glad(y); if (g > bv) { bv = g; by = y; } }
        return by / h;
    };
    const voor = verwacht ? piek(verwacht.voor - 0.07, verwacht.voor + 0.07) : piek(0.75, 0.95);
    const achter = verwacht ? piek(Math.max(verwacht.achter - 0.07, 0.3), Math.min(verwacht.achter + 0.07, voor - 0.04)) : piek(voor - 0.25, voor - 0.06);
    return { achter, voor };
}

/** Schuift en schaalt de foto zo dat beide lijnen precies op die van de set vallen. 1600 × 2400. */
export async function legOpPlank(foto: Buffer, doel: Lijnen): Promise<{ png: Buffer; gelukt: boolean; reden?: string; gevonden: Lijnen }> {
    const meta = await sharp(foto).metadata();
    const W1 = meta.width!, H1 = meta.height!, W = 1600, H = 2400;
    const l = await tafelLijnen(foto, doel);
    const s = (doel.voor - doel.achter) / (l.voor - l.achter);
    if (!(s > 0.7 && s < 1.4)) return { png: foto, gelukt: false, gevonden: l, reden: 'The tabletop does not match the set: keep the exact framing, camera height and angle of image 2.' };
    const k = (s * H) / H1;
    const W1k = Math.round(W1 * k), H1k = Math.round(H1 * k);
    const top = Math.round(l.achter * H1 * k - doel.achter * H), left = Math.round((W1k - W) / 2);
    const tekort = Math.max(0, -top, top + H - H1k, -left, left + W - W1k);
    if (tekort > H * 0.1) return { png: foto, gelukt: false, gevonden: l, reden: 'The camera is too close: keep the exact framing of image 2, the product must not fill more of the frame than the outline.' };
    // Kleine randjes ontbreken: vullen door te spiegelen (onzichtbaar bij een effen muur en plank).
    const pad = tekort + 2;
    const groot = await sharp(foto).resize(W1k, H1k, { kernel: 'lanczos3' })
        .extend({ top: pad, bottom: pad, left: pad, right: pad, extendWith: 'mirror' }).toBuffer();
    const png = await sharp(groot).extract({ left: left + pad, top: top + pad, width: W, height: H }).png().toBuffer();
    return { png, gelukt: true, gevonden: l };
}

/**
 * De laatste paar procent maat (Mathijs, 20 dec: "doe maar"): de code schaalt het product
 * met zijn eigen licht en schaduw rond de voet naar de exacte maat. Wat erachter vrijkomt
 * wordt gevuld met de lege set (op de plank gelegd en op kleur gebracht). Hooguit 15%.
 */
export async function naSchalen(png: Buffer, m: Meting, vul: number, set: Buffer): Promise<{ png: Buffer; factor: number }> {
    const W = 1600, H = 2400;
    const boven = (await verfijnRand(png, m.boven, m)) * H, onder = (await verfijnRand(png, m.onder, m)) * H;
    const f = (vul * H) / (onder - boven);
    if (!(f > 0.85 && f < 1.15) || Math.abs(f - 1) < 0.01) return { png, factor: 1 };
    const cx = ((m.links + m.rechts) / 2) * W, bw = (m.rechts - m.links) * W;
    const x0 = Math.max(0, Math.round(cx - bw * 1.1)), x1 = Math.min(W, Math.round(cx + bw * 1.1));
    const y0 = Math.max(0, Math.round(boven - H * 0.05)), y1 = Math.min(H, Math.round(onder + H * 0.05));
    const rw = x1 - x0, rh = y1 - y0;
    const veer = Math.max(8, Math.round(Math.min(rw, rh) * 0.06));
    const masker = async (w: number, h: number) => sharp(Buffer.from(
        `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect x="${veer}" y="${veer}" width="${w - 2 * veer}" height="${h - 2 * veer}" fill="#fff"/></svg>`,
    )).blur(veer / 2).extractChannel(0).toBuffer();
    const metMasker = async (rgb: Buffer, w: number, h: number) => sharp(rgb).resize(w, h).removeAlpha().joinChannel(await masker(w, h)).png().toBuffer();

    // 1. Achtergrond: de lege set op dezelfde plek, op de kleur van deze foto gebracht.
    const setOp = sharp(set).resize(W, H, { fit: 'fill' }).removeAlpha();
    const sRaw = await setOp.clone().extract({ left: x0, top: y0, width: rw, height: rh }).raw().toBuffer();
    const pRaw = await sharp(png).extract({ left: x0, top: y0, width: rw, height: rh }).removeAlpha().raw().toBuffer();
    const rand = (i: number) => { const x = i % rw, y = Math.floor(i / rw); return x < veer * 2 || x >= rw - veer * 2 || y < veer * 2 || y >= rh - veer * 2; };
    const stat = (b: Buffer) => [0, 1, 2].map((c) => { let n = 0, sm = 0, sq = 0; for (let i = 0; i < rw * rh; i++) if (rand(i)) { const v = b[i * 3 + c]; n++; sm += v; sq += v * v; } const g = sm / n; return { g, sd: Math.sqrt(Math.max(1, sq / n - g * g)) }; });
    const sS = stat(sRaw), sP = stat(pRaw);
    const vul2 = Buffer.alloc(rw * rh * 3);
    for (let i = 0; i < rw * rh; i++) for (let c = 0; c < 3; c++) vul2[i * 3 + c] = Math.max(0, Math.min(255, Math.round((sRaw[i * 3 + c] - sS[c].g) * (sP[c].sd / sS[c].sd) + sP[c].g)));
    const achter = await metMasker(await sharp(vul2, { raw: { width: rw, height: rh, channels: 3 } }).png().toBuffer(), rw, rh);

    // 2. Het product met zijn omgeving, geschaald rond de voet.
    const nw = Math.round(rw * f), nh = Math.round(rh * f);
    const voetY = onder - y0;
    let nx = Math.round(cx - (cx - x0) * f), ny = Math.round(onder - voetY * f);
    const deel = await metMasker(await sharp(png).extract({ left: x0, top: y0, width: rw, height: rh }).png().toBuffer(), nw, nh);
    let stuk = deel;
    // Binnen het beeld houden.
    const cl = Math.max(0, -nx), ct = Math.max(0, -ny), cr = Math.max(0, nx + nw - W), cb = Math.max(0, ny + nh - H);
    if (cl || ct || cr || cb) { stuk = await sharp(deel).extract({ left: cl, top: ct, width: nw - cl - cr, height: nh - ct - cb }).png().toBuffer(); nx += cl; ny += ct; }
    const uit = await sharp(png).composite([
        ...(f < 1 ? [{ input: achter, left: x0, top: y0 }] : []),
        { input: stuk, left: nx, top: ny },
    ]).png().toBuffer();
    return { png: uit, factor: f };
}

/** Uitkomst van de plank- en maatcontrole na het rechtleggen. */
export async function controleerPlek(png: Buffer, m: Meting, vul: number): Promise<string[]> {
    const fout: string[] = [];
    const boven = await verfijnRand(png, m.boven, m), onder = await verfijnRand(png, m.onder, m);
    if (Math.abs(onder - VOET_OP) > 0.015) fout.push(`Move the ${'product'} ${onder > VOET_OP ? 'slightly backwards (further from the camera)' : 'slightly forwards (closer to the camera)'} on the tabletop, so its base sits ${Math.abs(Math.round((onder - VOET_OP) * 100))}% of the image height ${onder > VOET_OP ? 'higher' : 'lower'} than now.`);
    const deel = onder - boven;
    if (Math.abs(deel - vul) / vul > KEUR_REGELS.maatAfwijkingMaxPct / 100 + 0.01) fout.push(`Make the product ${deel > vul ? 'smaller' : 'larger'}: it is ${Math.round(deel * 100)}% of the image height and must be ${Math.round(vul * 100)}%, keeping its base where it is and its proportions.`);
    return fout;
}

export interface Poging { png: Buffer; keuring: Keuring }

export async function fotografeer(productFoto: Buffer, v: Verwacht, opties: { set?: BierSet; pogingen?: number; zonderGoud?: boolean } = {}): Promise<{ beste: Poging; pogingen: Poging[]; maat?: Blik; vul?: number; metGoud?: boolean; etiket?: string[] }> {
    const set = await readFile(join(process.cwd(), 'public', BIER_SETS[opties.set ?? 'olijf-staal']));
    const product = await sharp(productFoto).jpeg({ quality: 95 }).toBuffer();
    const uit = v.verpakking === 'blik' ? await knipProduct(productFoto).catch(() => null) : null;
    const maat = v.verpakking === 'blik' ? welkBlik(v.inhoudCl, uit ? uit.hoogte / uit.breedte : null) : welkeFles(v.inhoudCl);
    const vul = vulling(v, maat);
    const sjabloon = await maatSjabloon(set, maat, vul, v.verpakking);
    const setLijnen = await tafelLijnen(set);
    const [goud, etiket] = await Promise.all([opties.zonderGoud ? null : haalGoud(maat.id), leesEtiket(productFoto).catch(() => [] as string[])]);
    const pogingen: Poging[] = [];
    let vorigRuw: Buffer | null = null;
    for (let i = 0; i < (opties.pogingen ?? 3); i++) {
        const fouten = pogingen[pogingen.length - 1]?.keuring.fouten ?? [];
        const ruw: Buffer = vorigRuw && fouten.length
            ? await maakMetBeelden([{ data: vorigRuw, mime: 'image/png' }, { data: product, mime: 'image/jpeg' }], bijstuurPrompt(v, fouten, etiket))
            : await maakMetBeelden([{ data: product, mime: 'image/jpeg' }, { data: set, mime: 'image/jpeg' }, { data: sjabloon, mime: 'image/jpeg' }, ...(goud ? [{ data: goud, mime: 'image/jpeg' }] : [])], fotograafPrompt(v, maat, etiket, !!goud));
        vorigRuw = ruw;
        const plank = await legOpPlank(ruw, setLijnen);
        let png = plank.png;
        let { keuring, meting } = await keurmeester(png, v);
        if (plank.gelukt && meting) {
            const na = await naSchalen(png, meting, vul, set);
            if (na.factor !== 1) {
                png = na.png;
                ({ keuring, meting } = await keurmeester(png, v));
            }
        }
        if (!plank.gelukt) keuring.fouten.push(plank.reden!);
        else if (meting) keuring.fouten.push(...(await controleerPlek(png, meting, vul)));
        keuring.goed = !keuring.fouten.length;
        pogingen.push({ png, keuring });
        if (keuring.goed) break;
    }
    const goede = pogingen.filter((p) => p.keuring.goed);
    return { beste: goede[0] ?? pogingen.reduce((a, b) => (b.keuring.fouten.length < a.keuring.fouten.length ? b : a)), pogingen, maat, vul, metGoud: !!goud, etiket };
}
