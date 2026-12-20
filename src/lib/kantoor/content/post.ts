/**
 * Postschrijver (Claude schrijft, code tekent) — één socialconcept per levering.
 *
 * Claude schrijft de header en de tekst, alleen uit klare vakjes. Code keurt
 * de tekst (geen prijs, geen Untappd, elk bier genoemd) en tekent het beeld:
 * 1080 × 1350, het logo bovenaan in het midden, daaronder de header, dan de
 * studiofoto's, onderaan de namen. Huisregel: altijd header en logo.
 *
 * Het concept gaat naar kantoor_concepten. Naar Metricool pas als die
 * gekoppeld is, en dan alleen als "ter review": nooit zelf publiceren.
 */
import { createCanvas, loadImage, type Image, type SKRSContext2D } from '@napi-rs/canvas';
import sharp from 'sharp';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { laadLettertypes } from './kaartje';
import { klaar, ontbreekt, type ContentPaspoort } from './paspoort';
import { leesJson, claudeAanroep, type VraagClaude } from './quiz';

export const POST_W = 1080, POST_H = 1350;
export const MAX_FOTOS = 4;
export const POST_SLOT = 'Geniet, maar drink met mate. Niet onder de 18.';
const C = { paper: '#FFFFFF', ink: '#1F1F1C', soft: '#56574C', olive: '#5B6236', gold: '#A3833F', line: '#D6D3C6' };
const FD = '"Bitter", Georgia, serif', FU = '"Barlow Semi Condensed", "Arial Narrow", sans-serif';

export interface PostTekst {
    /** Kort, groot op het beeld: hooguit 30 tekens. */
    header: string;
    /** Het bijschrift. */
    tekst: string;
    hashtags: string[];
}

export function postPrompt(paspoorten: ContentPaspoort[], fouten: string[] = []): string {
    const feiten = paspoorten.map((p) => ({
        naam: klaar(p.naam), brouwerij: klaar(p.brouwerij), stijl: klaar(p.stijl),
        alcohol: klaar(p.alcoholPct), cl: klaar(p.inhoudCl), smaak: klaar(p.smaaktekst), lekker_bij: klaar(p.combinatie),
    }));
    return [
        'Je schrijft een Instagram- en Facebookpost voor Hop & Bites, een winkel met eigen vlees en speciaalbier in Schoonoord (Drenthe).',
        'Er zijn nieuwe bieren binnen. Schrijf:',
        '- "header": een korte kop voor op de foto, hooguit 30 tekens, zonder emoji.',
        '- "tekst": het bijschrift, 3 tot 6 korte zinnen. Noem elk bier bij naam. Warm en nuchter, zoals een slager-ondernemer praat; geen reclamepraat, geen superlatieven als "de beste".',
        '- "hashtags": 3 tot 6 hashtags, zonder #.',
        '',
        'Regels: gebruik alleen de feiten hieronder. Geen prijzen, geen openingstijden, geen cijfers of scores van websites, noem Untappd niet.',
        'Spoor niet aan tot veel drinken en richt je niet op jongeren. Geen emoji in de header; in de tekst hooguit twee.',
        '',
        'Feiten (JSON):',
        JSON.stringify(feiten, null, 1),
        '',
        ...(fouten.length ? ['Je vorige poging werd afgekeurd. Los dit op:', ...fouten.map((f) => `- ${f}`), ''] : []),
        'Antwoord met alleen JSON: {"header": "...", "tekst": "...", "hashtags": ["..."]}',
    ].join('\n');
}

export function controleerPost(t: unknown, paspoorten: ContentPaspoort[]): string[] {
    const p = t as Partial<PostTekst> | null;
    if (!p || typeof p.header !== 'string' || typeof p.tekst !== 'string' || !Array.isArray(p.hashtags)) return ['geen geldige post (header, tekst, hashtags)'];
    const f: string[] = [];
    if (!p.header.trim()) f.push('header leeg');
    if (p.header.length > 30) f.push(`header is ${p.header.length} tekens (max 30)`);
    if (/\p{Extended_Pictographic}/u.test(p.header)) f.push('emoji in de header');
    if (p.tekst.length > 1200) f.push('tekst te lang (max 1200 tekens)');
    if (/€|\beuro\b|\d+,\d{2}\b/i.test(p.header + p.tekst)) f.push('prijs genoemd');
    if (/untappd/i.test(JSON.stringify(p))) f.push('Untappd genoemd');
    if (/\b(beste|nummer 1|ultieme)\b/i.test(p.tekst)) f.push('superlatief');
    if (p.hashtags.length < 3 || p.hashtags.length > 6) f.push(`${p.hashtags.length} hashtags (3 tot 6)`);
    const laag = p.tekst.toLowerCase();
    for (const pp of paspoorten) { const n = klaar(pp.naam); if (n && !laag.includes(n.toLowerCase())) f.push(`"${n}" niet genoemd`); }
    return f;
}

/** Het bijschrift zoals het naar Metricool gaat: tekst, slotzin, hashtags. */
export function bijschrift(t: PostTekst): string {
    const tags = t.hashtags.map((h) => '#' + h.replace(/^#/, '').replace(/\s+/g, '')).join(' ');
    return `${t.tekst.trim()}\n\n${POST_SLOT}\n\n${tags}`;
}

export interface PostTekstUitslag { tekst: PostTekst | null; pogingen: number; fouten: string[]; tokens: { invoer: number; uitvoer: number } }

export async function schrijfPost(paspoorten: ContentPaspoort[], vraag: VraagClaude = claudeAanroep(undefined, 800)): Promise<PostTekstUitslag> {
    let fouten: string[] = [];
    const tokens = { invoer: 0, uitvoer: 0 };
    for (let poging = 1; poging <= 2; poging++) {
        const r = await vraag(postPrompt(paspoorten, fouten));
        tokens.invoer += r.invoer; tokens.uitvoer += r.uitvoer;
        const t = leesJson(r.tekst);
        fouten = controleerPost(t, paspoorten);
        if (!fouten.length) return { tekst: t as PostTekst, pogingen: poging, fouten, tokens };
    }
    return { tekst: null, pogingen: 2, fouten, tokens };
}

// ---------------------------------------------------------------- beeld

let logoCache: Image | null = null;
async function logo(root: string): Promise<Image> {
    if (logoCache) return logoCache;
    // Het logo heeft een witte rand; trim die weg zodat het precies in het midden staat.
    const bijgesneden = await sharp(await readFile(join(root, 'public', 'logo.png'))).trim({ threshold: 12 }).png().toBuffer();
    logoCache = await loadImage(bijgesneden);
    return logoCache;
}

function passend(ctx: SKRSContext2D, tekst: string, gewicht: number, fam: string, startPx: number, maxW: number, minPx: number) {
    let px = startPx;
    ctx.font = `${gewicht} ${px}px ${fam}`;
    while (px > minPx && ctx.measureText(tekst).width > maxW) { px -= 2; ctx.font = `${gewicht} ${px}px ${fam}`; }
    return px;
}

/** "cover": vul het vak, snij gelijk af aan twee kanten. */
function tekenCover(ctx: SKRSContext2D, img: Image, x: number, y: number, w: number, h: number) {
    const s = Math.max(w / img.width, h / img.height), sw = w / s, sh = h / s;
    ctx.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, x, y, w, h);
}

export interface PostBeeld { png: Buffer; meldingen: string[] }

/**
 * Tekent het postbeeld. fotos = de studiofoto's (bytes), in dezelfde volgorde
 * als de paspoorten; hooguit MAX_FOTOS komen erop.
 */
export async function tekenPost(paspoorten: ContentPaspoort[], header: string, fotos: Buffer[], root = process.cwd()): Promise<PostBeeld> {
    laadLettertypes(root);
    const meldingen: string[] = [];
    const cv = createCanvas(POST_W, POST_H), ctx = cv.getContext('2d');
    ctx.fillStyle = C.paper; ctx.fillRect(0, 0, POST_W, POST_H);

    // 1. logo bovenaan in het midden
    const lg = await logo(root);
    const lgW = 300, lgH = lgW * (lg.height / lg.width), lgY = 48;
    ctx.drawImage(lg, (POST_W - lgW) / 2, lgY, lgW, lgH);

    // 2. header, gecentreerd, met een gouden lijntje eronder
    const hY = lgY + lgH + 92;
    ctx.fillStyle = C.ink; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    const hpx = passend(ctx, header, 800, FD, 78, POST_W - 140, 44);
    if (hpx < 56) meldingen.push('header lang: kleiner gezet');
    ctx.fillText(header, POST_W / 2, hY);
    ctx.fillStyle = C.gold; ctx.fillRect(POST_W / 2 - 60, hY + 26, 120, 4);

    // 3. foto's
    const fy = hY + 62, fh = POST_H - 150 - fy, gap = 16, mx = 56;
    const n = Math.min(fotos.length, MAX_FOTOS);
    if (fotos.length > MAX_FOTOS) meldingen.push(`${fotos.length} foto's: de eerste ${MAX_FOTOS} staan erop`);
    if (n === 0) { meldingen.push('geen foto'); }
    const fw = (POST_W - 2 * mx - gap * (n - 1)) / Math.max(1, n);
    for (let i = 0; i < n; i++) {
        const img = await loadImage(fotos[i]);
        const x = mx + i * (fw + gap);
        ctx.save(); ctx.beginPath(); ctx.roundRect(x, fy, fw, fh, 14); ctx.clip();
        tekenCover(ctx, img, x, fy, fw, fh);
        ctx.restore();
    }

    // 4. onderbalk: namen en slotzin
    const by = POST_H - 150;
    ctx.fillStyle = C.olive; ctx.fillRect(0, by + 26, POST_W, POST_H - by - 26);
    const namen = paspoorten.map((p) => klaar(p.naam)).filter(Boolean).join('  ·  ');
    ctx.fillStyle = '#FFFFFF';
    passend(ctx, namen, 700, FD, 40, POST_W - 120, 24);
    ctx.fillText(namen, POST_W / 2, by + 86);
    ctx.font = `500 26px ${FU}`; ctx.fillStyle = '#E9E6D8';
    ctx.fillText(POST_SLOT, POST_W / 2, by + 126);

    return { png: cv.toBuffer('image/png'), meldingen };
}

export function postKanBeginnen(paspoorten: ContentPaspoort[]): string[] {
    return paspoorten.flatMap((p) => ontbreekt(p, 'post').map((v) => `${klaar(p.naam) ?? p.id}: ${v}`));
}
