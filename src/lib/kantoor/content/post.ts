/**
 * Postschrijver (Claude schrijft, code tekent) — één socialconcept per levering.
 *
 * Claude schrijft de header en de tekst, alleen uit klare vakjes. Code keurt
 * de tekst (geen prijs, geen Untappd, elk bier genoemd) en tekent het beeld:
 * een carrousel van 1080 × 1350, per bier één slide: de studiofoto over de
 * hele slide, logo bovenaan in het midden, de header eronder. Huisregel:
 * altijd header en logo.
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
/** Instagram-carrousel: hooguit 10 slides. */
export const MAX_FOTOS = 10;
export const POST_SLOT = 'Geniet, maar drink met mate. Niet onder de 18.';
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

/*
 * Het beeld is een carrousel: één slide per bier, 1080 × 1350 (4:5, het
 * grootste formaat in de feed). De studiofoto vult de hele slide; het
 * logo (in crème) en de header staan bovenin op de donkere achterwand van de
 * set, met een zachte schaduw erachter zodat ze altijd leesbaar zijn.
 * Slide 1 krijgt de header van Claude, de volgende slides de naam van het bier.
 */

let logoCache: Image | null = null;
/** Het logo als crème silhouet op transparant: wit wordt doorzichtig, de rest crème. */
export async function logoLicht(root: string): Promise<Image> {
    if (logoCache) return logoCache;
    const { data, info } = await sharp(await readFile(join(root, 'public', 'logo.png')))
        .trim({ threshold: 12 }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const [r, g, b] = [0xF4, 0xEF, 0xE2];
    for (let i = 0; i < data.length; i += 4) {
        const donker = 255 - Math.min(data[i], data[i + 1], data[i + 2]);
        data[i] = r; data[i + 1] = g; data[i + 2] = b;
        data[i + 3] = Math.min(255, Math.round(donker * 1.6));
    }
    logoCache = await loadImage(await sharp(data, { raw: info }).png().toBuffer());
    return logoCache;
}

export function passend(ctx: SKRSContext2D, tekst: string, gewicht: number, fam: string, startPx: number, maxW: number, minPx: number) {
    let px = startPx;
    ctx.font = `${gewicht} ${px}px ${fam}`;
    while (px > minPx && ctx.measureText(tekst).width > maxW) { px -= 2; ctx.font = `${gewicht} ${px}px ${fam}`; }
    return px;
}

function spatie(ctx: SKRSContext2D, t: string, x: number, y: number, tr: number) {
    const w = [...t].reduce((a, c) => a + ctx.measureText(c).width, 0) + tr * (t.length - 1);
    let cx = x - w / 2;
    ctx.textAlign = 'left';
    for (const c of t) { ctx.fillText(c, cx, y); cx += ctx.measureText(c).width + tr; }
    ctx.textAlign = 'center';
}

export interface PostBeeld { slides: Buffer[]; meldingen: string[] }

/** Onderregel per bier: stijl · alcohol · inhoud, alleen wat klaar is. */
export function onderregel(p: ContentPaspoort): string {
    const alc = klaar(p.alcoholPct), cl = klaar(p.inhoudCl);
    return [klaar(p.stijl), alc !== null ? `${String(alc).replace('.', ',')}%` : null, cl ? `${cl} cl` : null].filter(Boolean).join('  ·  ');
}

/**
 * Tekent de slides. fotos = de studiofoto's (bytes), in dezelfde volgorde als
 * de paspoorten; hooguit MAX_FOTOS slides.
 */
export async function tekenPost(paspoorten: ContentPaspoort[], header: string, fotos: Buffer[], root = process.cwd()): Promise<PostBeeld> {
    laadLettertypes(root);
    const meldingen: string[] = [];
    const lg = await logoLicht(root);
    const n = Math.min(fotos.length, paspoorten.length, MAX_FOTOS);
    if (paspoorten.length > MAX_FOTOS) meldingen.push(`${paspoorten.length} bieren: de eerste ${MAX_FOTOS} krijgen een slide`);
    if (n === 0) meldingen.push('geen foto');
    const slides: Buffer[] = [];

    for (let i = 0; i < n; i++) {
        const p = paspoorten[i];
        const cv = createCanvas(POST_W, POST_H), ctx = cv.getContext('2d');
        ctx.fillStyle = '#20231A'; ctx.fillRect(0, 0, POST_W, POST_H);

        // 1. de studiofoto, over de hele breedte; een stukje van de onderkant valt weg
        const img = await loadImage(fotos[i]);
        const s = POST_W / img.width, h = img.height * s;
        // 3 % omhoog: meer tafel onder het blik, de kop blijft op de achterwand
        ctx.drawImage(img, 0, Math.max(-0.03 * h, POST_H - h), POST_W, h);

        // 2. zachte schaduw bovenin, voor de leesbaarheid
        const sch = ctx.createLinearGradient(0, 0, 0, 380);
        sch.addColorStop(0, 'rgba(14,16,10,0.62)'); sch.addColorStop(0.6, 'rgba(14,16,10,0.28)'); sch.addColorStop(1, 'rgba(14,16,10,0)');
        ctx.fillStyle = sch; ctx.fillRect(0, 0, POST_W, 380);

        // 3. logo bovenaan in het midden
        const lgH = 72, lgW = lgH * (lg.width / lg.height);
        ctx.drawImage(lg, (POST_W - lgW) / 2, 40, lgW, lgH);

        // 4. header en onderregel
        const kop = i === 0 ? header : (klaar(p.naam) ?? '');
        const sub = i === 0 ? [klaar(p.naam), onderregel(p)].filter(Boolean).join('  ·  ') : onderregel(p);
        ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
        ctx.shadowColor = 'rgba(0,0,0,0.35)'; ctx.shadowBlur = 18;
        ctx.fillStyle = '#F4EFE2';
        const hpx = passend(ctx, kop, 800, FD, 60, POST_W - 160, 40);
        if (hpx < 48) meldingen.push(`slide ${i + 1}: header lang, kleiner gezet`);
        ctx.fillText(kop, POST_W / 2, 184);
        ctx.fillStyle = '#D9C38E';
        const subT = sub.toUpperCase();
        passend(ctx, subT, 600, FU, 26, POST_W - 200, 18);
        spatie(ctx, subT, POST_W / 2, 224, 2.2);
        ctx.shadowBlur = 0;

        slides.push(cv.toBuffer('image/png'));
    }
    return { slides, meldingen };
}

export function postKanBeginnen(paspoorten: ContentPaspoort[]): string[] {
    return paspoorten.flatMap((p) => ontbreekt(p, 'post').map((v) => `${klaar(p.naam) ?? p.id}: ${v}`));
}
