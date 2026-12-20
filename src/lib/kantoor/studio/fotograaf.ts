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
export async function keurmeester(foto: Buffer, v: Verwacht, opties: { model?: string; regels?: string[] } = {}): Promise<{ keuring: Keuring; meting: Meting | null }> {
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

Expected label: brewery "${v.brouwerij}", beer name "${v.naam}", volume "${v.inhoudCl}cL" (or "${v.inhoudCl} cl").${opties.regels?.length ? ` These exact text lines must each appear on the label, letter for letter (case may differ): ${opties.regels.map((r) => `"${r}"`).join(', ')}. A changed, added or missing letter in any of them (for example "DIPA STRATA" instead of "DDH STRATA") is a spelling error.` : ''} The style text may differ from our data; it only has to be correctly spelled real words. Ignore tiny text on the side panel.

1. Read the large text exactly as drawn, letter by letter, always including the volume line (such as \"44cL\" or \"1 PINT (16 OZ)\"). AI images often draw an A like an R ("HRZY", "INDIR"): that is an error. Do not autocorrect in your head.
2. Score in whole numbers:
   - leesbaarheid 0–100: how crisp and easy to read ALL large text and the logo are (100 = perfect; lower for glare, blur, low contrast, drops over letters).
   - druppels: percentage of the label surface covered by condensation drops (0–100).
   - glans: percentage of the large text/logo washed out by light reflection or glare (0–100).
   - echtheid 0–100: how much it looks like a real unedited studio photo (lower for melted letters, warped shape, plastic look, CGI look, wrong perspective).
3. Measure in image 1 the product's bounding box as fractions of the image (0 = top/left, 1 = bottom/right): boven (top of lid/cap), onder (lowest point of the base), links, rechts. Be precise.

Answer ONLY with JSON: {"gelezen": "...", "spelling_goed": true|false, "spelfouten": ["<Dutch>"], "leesbaarheid": n, "druppels": n, "glans": n, "echtheid": n, "boven": f, "onder": f, "links": f, "rechts": f}` },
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
        // De inhoud controleert de code zelf: Nederlands etiket, geen ounces of pints.
        const gelezen = (k.gelezen ?? '').toUpperCase();
        if (/\b(OZ|PINT|FL)\b/.test(gelezen)) fouten.push(`The label still shows ounces or pints: the volume line must read exactly "${v.inhoudCl}cL".`);
        else if (!new RegExp(`\\b${v.inhoudCl}\\s*CL\\b`).test(gelezen)) fouten.push(`The volume "${v.inhoudCl}cL" is missing on the label.`);
        if (!k.spelling_goed || k.spelfouten?.length) fouten.push(...(k.spelfouten?.length ? k.spelfouten : ['spelfout op het etiket']));
        const sc = { leesbaarheid: k.leesbaarheid ?? 0, druppels: k.druppels ?? 100, glans: k.glans ?? 100, echtheid: k.echtheid ?? 0 };
        if (sc.leesbaarheid < R.leesbaarheidMin) fouten.push(`Text not crisp enough (readability ${sc.leesbaarheid}/100, needs ${R.leesbaarheidMin}): make all label text sharp and evenly lit.`);
        if (sc.druppels > R.druppelsOpEtiketMaxPct) fouten.push(`Too many drops (${sc.druppels}% of the label, max ${R.druppelsOpEtiketMaxPct}%): far fewer drops, none on the text.`);
        if (sc.glans > R.glansOpTekstMaxPct) fouten.push(`Glare over the text (${sc.glans}%, max ${R.glansOpTekstMaxPct}%): no reflection or hotspot over any letters.`);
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

/** Uitkomst van de plank- en maatcontrole na het rechtleggen. */
export async function controleerPlek(png: Buffer, m: Meting, vul: number): Promise<string[]> {
    const fout: string[] = [];
    const boven = await verfijnRand(png, m.boven, m), onder = await verfijnRand(png, m.onder, m);
    if (Math.abs(onder - VOET_OP) > 0.015) fout.push(`Move the ${'product'} ${onder > VOET_OP ? 'slightly backwards (further from the camera)' : 'slightly forwards (closer to the camera)'} on the tabletop, so its base sits ${Math.abs(Math.round((onder - VOET_OP) * 100))}% of the image height ${onder > VOET_OP ? 'higher' : 'lower'} than now.`);
    const deel = onder - boven;
    if (Math.abs(deel - vul) / vul > KEUR_REGELS.maatAfwijkingMaxPct / 100 + 0.01) fout.push(`Make the product ${deel > vul ? 'smaller' : 'larger'}: it is ${Math.round(deel * 100)}% of the image height and must be ${Math.round(vul * 100)}%, keeping its base where it is and its proportions.`);
    return fout;
}

/**
 * De opzet (advies van Gemini zelf, 20 dec, getest door Mathijs in de Gemini-app):
 * de code zet het uitgeknipte product op exact de juiste maat en plek op de lege set.
 * Dat mag er plat uitzien; Gemini maakt er daarna één echte foto van zonder iets te
 * verschuiven. Zo liggen plank, plek en maat vast vóórdat Gemini begint.
 */
export const BEELD = { breedte: 1600, hoogte: 2400 } as const;
export interface Kader { x: number; y: number; b: number; h: number }
export async function maakOpzet(productFoto: Buffer, set: Buffer, maat: Blik, vul: number, verpakking: 'blik' | 'fles'): Promise<{ jpg: Buffer; kader: Kader }> {
    const uit = await knipProduct(productFoto);
    if (!uit) throw new Error('product niet uit de foto te knippen (geen witte achtergrond?)');
    const { breedte: W, hoogte: H } = BEELD;
    const h = Math.round(vul * H);
    // Blikken in hun echte verhouding (een Amerikaanse render is vaak slanker); flessen zoals ze zijn.
    const b = Math.round(verpakking === 'blik' ? h * (maat.diameterMm / maat.hoogteMm) : h * (uit.breedte / uit.hoogte));
    const product = await sharp(uit.data, { raw: { width: uit.breedte, height: uit.hoogte, channels: 4 } }).resize(b, h, { fit: 'fill', kernel: 'lanczos3' }).png().toBuffer();
    const kader = { x: Math.round((W - b) / 2), y: Math.round(VOET_OP * H) - h, b, h };
    const jpg = await sharp(set).resize(W, H, { fit: 'fill' }).composite([{ input: product, left: kader.x, top: kader.y }]).jpeg({ quality: 94 }).toBuffer();
    return { jpg, kader };
}

/**
 * Staat het product nog precies waar de opzet het zette? Vergelijkt de randen (vorm,
 * niet licht) van opzet en foto rond het kader, bij kleine verschuivingen en schalen.
 * Geen schatting van een taalmodel: pure meting.
 */
export async function vergelijkMetOpzet(opzet: Buffer, foto: Buffer, k: Kader): Promise<{ dx: number; dy: number; schaal: number; gelijk: number }> {
    const f = 4, W = BEELD.breedte / f, H = BEELD.hoogte / f;
    const randen = async (buf: Buffer) => {
        const { data } = await sharp(buf).resize(W, H, { fit: 'fill' }).removeAlpha().greyscale().blur(1).raw().toBuffer({ resolveWithObject: true });
        const r = new Float32Array(W * H);
        for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x; r[i] = Math.abs(data[i + 1] - data[i - 1]) + Math.abs(data[i + W] - data[i - W]); }
        return r;
    };
    const [a, b] = await Promise.all([randen(opzet), randen(foto)]);
    const x0 = Math.floor(k.x / f) - 4, x1 = Math.ceil((k.x + k.b) / f) + 4, y0 = Math.floor(k.y / f) - 4, y1 = Math.ceil((k.y + k.h) / f) + 2;
    const cx = (k.x + k.b / 2) / f, voet = (k.y + k.h) / f;
    let best = { dx: 0, dy: 0, schaal: 1, gelijk: -1 };
    for (const sc of [0.94, 0.96, 0.98, 1, 1.02, 1.04, 1.06]) for (let dy = -8; dy <= 8; dy += 2) for (let dx = -8; dx <= 8; dx += 2) {
        let sab = 0, saa = 0, sbb = 0;
        for (let y = y0; y < y1; y += 1) for (let x = x0; x < x1; x += 1) {
            const xx = Math.round(cx + (x - cx) * sc + dx), yy = Math.round(voet + (y - voet) * sc + dy);
            if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
            const p = a[y * W + x], q = b[yy * W + xx]; sab += p * q; saa += p * p; sbb += q * q;
        }
        const c = saa && sbb ? sab / Math.sqrt(saa * sbb) : 0;
        if (c > best.gelijk) best = { dx: dx * f, dy: dy * f, schaal: sc, gelijk: c };
    }
    return best;
}

/** De delen van de productnaam (Elings: "In The Steep - DDH Strata") horen altijd op het etiket. */
export function metNaamRegels(regels: string[], naam: string): string[] {
    const uit = [...regels];
    for (const deel of naam.split(/\s*[–:]\s+|\s+-\s+/).map((d) => d.trim()).filter(Boolean)) {
        if (!uit.some((r) => r.toLowerCase().replace(/\s+/g, ' ') === deel.toLowerCase())) uit.push(deel.toUpperCase());
    }
    return uit;
}

/** De receptkaart: de prompt die Gemini zelf schreef, met per bier de etikettekst en de inhoud. */
export function fotograafPrompt(v: Verwacht, etiket: string[]): string {
    const ding = v.verpakking === 'blik' ? 'can' : 'bottle';
    const materiaal = v.verpakking === 'blik' ? 'aluminium' : 'glass';
    const blank = v.verpakking === 'blik' ? 'bare aluminium shoulder and lower rim' : 'bare glass of the neck and shoulder';
    const tekst = etiket.length ? etiket.map((t) => `"${t}"`).join(', ') : `"${v.naam}"`;
    return `Transform Image 1 into a realistic, cohesive studio photograph while keeping the exact geometry and composition unchanged.

STRICT LAYOUT & GEOMETRY:
- Keep the ${v.inhoudCl}cl beer ${ding} from Image 1 at exactly the same position, size, height and width. Do not move, resize, tilt, crop or reshape it.
- Keep the olive plaster wall and the dark steel tabletop exactly as in Image 1, with the tabletop edges at exactly the same height.
- Keep the exact 2:3 portrait framing and camera angle of Image 1.

PRODUCT INTEGRATION & LIGHTING:
- Replace the flat pasted look of the ${ding} with realistic, natural studio lighting that matches the olive wall and the dark steel tabletop.
- Cast a soft, grounded contact shadow and a subtle reflection on the steel tabletop directly beneath and behind the base of the ${ding}, so it sits physically on the surface.
- Add gentle edge reflections from the olive wall and soft studio light along the left and right edges of the ${materiaal} ${ding}.
- Add only a few (5 to 8) small, sharp condensation droplets on the ${blank}. Keep the entire front label text area dry and free of droplets and glare.

LABEL ACCURACY:
- Use Image 2 as the exact reference for the label artwork, colours, typography, logos and finish. Where the text lines below differ from Image 2, the text lines below are correct.
- Keep every word, letter, logo and number sharp and exactly as printed: ${tekst}.
- This is the Dutch-market version. Wherever Image 2 shows a volume in ounces or pints (such as "1 PINT (16 OZ)" or "12 FL OZ"), that line now reads exactly "${v.inhoudCl}cL" instead, in the same typeface, size and place. There is no "PINT" and no "OZ" anywhere on the can.
- Place soft highlights only on the unprinted ${materiaal}, never over the label text.

STYLE:
Authentic commercial product photography, soft diffused studio lighting, subtle natural film grain, sharp focus across the whole label, no cutout seams, no floating edges. Portrait 2:3.`;
}

export interface Poging { png: Buffer; keuring: Keuring }

/**
 * Van leveranciersfoto naar studiofoto: opzet → Gemini (licht) → plank rechtleggen →
 * Keurmeester. Hooguit één herkansing (een nieuwe aanroep), dus meestal één beeld per bier.
 */
export async function fotografeer(productFoto: Buffer, v: Verwacht, opties: { set?: BierSet; pogingen?: number; regels?: string[] } = {}): Promise<{ beste: Poging; pogingen: Poging[]; maat: Blik; vul: number; etiket: string[] }> {
    const set = await readFile(join(process.cwd(), 'public', BIER_SETS[opties.set ?? 'olijf-staal']));
    const uit = v.verpakking === 'blik' ? await knipProduct(productFoto).catch(() => null) : null;
    const maat = v.verpakking === 'blik' ? welkBlik(v.inhoudCl, uit ? uit.hoogte / uit.breedte : null) : welkeFles(v.inhoudCl);
    const vul = vulling(v, maat);
    const [{ jpg: opzet, kader }, etiket, setLijnen] = await Promise.all([
        maakOpzet(productFoto, set, maat, vul, v.verpakking),
        // Vastgestelde etikettekst (van het echte Europese blik) gaat vóór wat Claude van de leveranciersfoto leest.
        opties.regels?.length ? Promise.resolve(opties.regels) : leesEtiket(productFoto).then((r) => metNaamRegels(r, v.naam)).catch(() => metNaamRegels([], v.naam)),
        tafelLijnen(set),
    ]);
    const product = await sharp(productFoto).jpeg({ quality: 95 }).toBuffer();
    const pogingen: Poging[] = [];
    for (let i = 0; i < (opties.pogingen ?? 2); i++) {
        const ruw = await maakMetBeelden([{ data: opzet, mime: 'image/jpeg' }, { data: product, mime: 'image/jpeg' }], fotograafPrompt(v, etiket), { temperatuur: 0.25 });
        const plank = await legOpPlank(ruw, setLijnen);
        const { keuring } = await keurmeester(plank.png, v, { regels: etiket });
        if (!plank.gelukt) keuring.fouten.push(plank.reden!);
        else {
            const m = await vergelijkMetOpzet(opzet, plank.png, kader);
            keuring.scores = { ...keuring.scores!, maat: Math.round(m.schaal * 100) };
            if (m.gelijk < 0.5) keuring.fouten.push(`Het product lijkt niet meer op de opzet (gelijkenis ${m.gelijk.toFixed(2)}).`);
            else if (Math.abs(m.schaal - 1) > 0.03) keuring.fouten.push(`Gemini veranderde de maat (${Math.round(m.schaal * 100)}%).`);
            else if (Math.hypot(m.dx, m.dy) > 0.015 * BEELD.hoogte) keuring.fouten.push(`Gemini verschoof het product (${m.dx}, ${m.dy} px).`);
        }
        keuring.goed = !keuring.fouten.length;
        pogingen.push({ png: plank.png, keuring });
        if (keuring.goed) break;
    }
    const goede = pogingen.filter((p) => p.keuring.goed);
    return { beste: goede[0] ?? pogingen.reduce((a, b) => (b.keuring.fouten.length < a.keuring.fouten.length ? b : a)), pogingen, maat, vul, etiket };
}
