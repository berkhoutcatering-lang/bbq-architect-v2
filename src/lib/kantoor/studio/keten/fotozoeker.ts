/**
 * Fotozoeker (Claude met internet + software). Zoekt per bier één echte
 * bronfoto van het juiste Europese blik: eerst de maker, dan EU-winkels met de
 * juiste cl, dan Elings. Niets gevonden = null (op Mathijs' lijst).
 *
 * Claude zoekt alleen pagina's en zegt daarna ja of nee op een foto (zelfde
 * bier? voorkant? EU-inhoud, geen oz?). Hij beschrijft geen etiket.
 * De code haalt de foto's van de pagina en keurt ze: effen achtergrond,
 * uitknipbaar, vorm past bij de verpakking, groot genoeg.
 */
import Anthropic from '@anthropic-ai/sdk';
import sharp from 'sharp';
import { welkBlik, welkeFles } from '../fotograaf';
import { knipBron, vormKlopt } from './knipper';

export const FOTOZOEKER_MODEL = 'claude-haiku-5-5';
export type BronSoort = 'maker' | 'eu_winkel' | 'elings' | 'eigen_foto';
const VOLGORDE: BronSoort[] = ['maker', 'eu_winkel', 'elings'];

export interface Gezocht { brouwerij: string; naam: string; inhoudCl: number; verpakking: 'blik' | 'fles' }
export interface Kandidaat { pagina: string; soort: BronSoort }
export interface Bronkeuze { soort: BronSoort; pagina: string; fotoUrl: string; foto: Buffer; clZichtbaar: boolean; reden: string }
export interface ZoekVerslag { keuze: Bronkeuze | null; geprobeerd: { url: string; reden: string }[]; tokens: { in: number; uit: number }; zoekopdrachten: number }

export interface Hulp {
    anthropic?: Anthropic;
    /** Haalt een pagina (tekst) of een foto (bytes). */
    haal?: (url: string) => Promise<Response>;
    /** Elings als laatste kans: de fotoUrl van het product. */
    elings?: () => Promise<{ pagina: string; fotoUrl: string } | null>;
}

const standaardHaal = (url: string) => fetch(url, { headers: { 'user-agent': 'Mozilla/5.0 (HopBites-BBQArchitect Fotozoeker; info@hop-bites.nl)' }, signal: AbortSignal.timeout(15000) });

/** Foto's op een productpagina: og:image, Shopify-productfoto's en grote <img>'s. Uniek, hooguit acht. */
export function fotosVanPagina(html: string, pagina: string): string[] {
    const uit: string[] = [];
    const zet = (u: string | undefined) => {
        if (!u) return;
        let v = u.trim().replace(/&amp;/g, '&');
        if (v.startsWith('//')) v = `https:${v}`;
        try { v = new URL(v, pagina).toString(); } catch { return; }
        if (!/\.(jpe?g|png|webp)(\?|$)/i.test(v)) return;
        if (/(logo|icon|sprite|favicon|banner|payment|flag)/i.test(v)) return;
        v = groteVersie(v);
        if (!uit.includes(v)) uit.push(v);
    };
    for (const m of html.matchAll(/<meta[^>]+(?:property|name)=["'](?:og:image|twitter:image)(?::secure_url)?["'][^>]*content=["']([^"']+)["']/gi)) zet(m[1]);
    for (const m of html.matchAll(/<meta[^>]+content=["']([^"']+)["'][^>]*(?:property|name)=["']og:image["']/gi)) zet(m[1]);
    for (const m of html.matchAll(/"(?:featured_image|src)"\s*:\s*"([^"]*cdn\.shopify\.com[^"]*)"/gi)) zet(m[1].replace(/\\\//g, '/'));
    for (const m of html.matchAll(/<img[^>]+(?:data-src|src)=["']([^"']+)["'][^>]*>/gi)) {
        if (/product|cdn\.shopify|wp-content\/uploads|media\/catalog|\/images?\//i.test(m[1])) zet(m[1]);
    }
    return uit.slice(0, 8);
}

/**
 * De grootste versie van een webshopfoto: Shopify met width=2000, WordPress
 * zonder het "-300x300"-achtervoegsel. Zo is de kleine tekst scherp genoeg.
 */
export function groteVersie(url: string): string {
    try {
        const u = new URL(url);
        if (/cdn\.shopify\.com|\/cdn\/shop\//.test(url)) {
            u.pathname = u.pathname.replace(/_(\d+x\d*|\d*x\d+)(?=\.(jpe?g|png|webp)$)/i, '');
            u.searchParams.set('width', '2000');
            return u.toString();
        }
        u.pathname = u.pathname.replace(/-\d{2,4}x\d{2,4}(?=\.(jpe?g|png|webp)$)/i, '');
        return u.toString();
    } catch { return url; }
}

/** Code-keuring van een kandidaatfoto (gratis). */
export async function fotoBruikbaar(foto: Buffer, g: Gezocht): Promise<{ ok: boolean; reden: string }> {
    const meta = await sharp(foto).metadata().catch(() => null);
    if (!meta?.width || !meta.height) return { ok: false, reden: 'geen beeld' };
    const k = await knipBron(foto).catch(() => null);
    if (!k) return { ok: false, reden: 'niet uit te knippen (geen effen achtergrond)' };
    if (Math.min(...k.achtergrond) < 200) return { ok: false, reden: 'achtergrond niet licht en effen' };
    if (k.hoogte < 500) return { ok: false, reden: `te klein (${k.hoogte} px hoog)` };
    const maat = g.verpakking === 'blik' ? welkBlik(g.inhoudCl, k.hoogte / k.breedte) : welkeFles(g.inhoudCl);
    if (g.verpakking === 'blik' && !vormKlopt(k, maat.diameterMm / maat.hoogteMm)) return { ok: false, reden: 'vorm past niet bij het blik' };
    if (k.hoogte > meta.height * 0.995) return { ok: false, reden: 'product loopt uit beeld' };
    return { ok: true, reden: 'bruikbaar' };
}

function json<T>(tekst: string, open: string, dicht: string): T | null {
    try { return JSON.parse(tekst.slice(tekst.indexOf(open), tekst.lastIndexOf(dicht) + 1)) as T; } catch { return null; }
}

/** Claude zoekt productpagina's, in de vaste volgorde. Geeft alleen URL's. */
export async function zoekPaginas(g: Gezocht, anthropic: Anthropic): Promise<{ kandidaten: Kandidaat[]; tokens: { in: number; uit: number }; zoekopdrachten: number; ruweTekst: string }> {
    const vraag = `Find product pages with a front-facing packshot (product on a plain white or light background) of this beer:
brewery "${g.brouwerij}", beer "${g.naam}", ${g.inhoudCl} cl ${g.verpakking === 'blik' ? 'can' : 'bottle'}, the European version (volume in cl or ml, not ounces or pints).

Order of preference:
1. "maker": the brewery's own website or webshop.
2. "eu_winkel": webshops in the EU (or UK) that sell exactly the ${g.inhoudCl} cl version. Prefer shops that photograph the product themselves (a real photo, not the brewery's 3D render).
Skip elingscraftbeer.shop (we already have that). Skip marketplaces, price aggregators, Untappd, Instagram and Facebook.

When you are done searching, answer ONLY with JSON: {"kandidaten": [{"pagina": "<url>", "soort": "maker" | "eu_winkel"}]} — at most 6, best first.`;
    const berichten: Anthropic.MessageParam[] = [{ role: 'user', content: vraag }];
    const tokens = { in: 0, uit: 0 };
    let zoekopdrachten = 0, tekst = '';
    // Webzoeken kan de beurt pauzeren (pause_turn): dan gaan we verder, hooguit drie keer.
    for (let ronde = 0; ronde < 3; ronde++) {
        const r = await anthropic.messages.create({
            model: FOTOZOEKER_MODEL,
            max_tokens: 1200,
            tools: [{ type: 'web_search_20260209', name: 'web_search', max_uses: 4 } as unknown as Anthropic.Tool],
            messages: berichten,
        });
        const gebruik = r.usage as { input_tokens: number; output_tokens: number; server_tool_use?: { web_search_requests?: number } };
        tokens.in += gebruik.input_tokens; tokens.uit += gebruik.output_tokens;
        zoekopdrachten += gebruik.server_tool_use?.web_search_requests ?? 0;
        tekst += r.content.map((c) => (c.type === 'text' ? c.text : '')).join('');
        if (r.stop_reason !== 'pause_turn') break;
        berichten.push({ role: 'assistant', content: r.content });
    }
    const j = json<{ kandidaten?: { pagina?: string; soort?: string }[] }>(tekst, '{', '}');
    const kandidaten = (j?.kandidaten ?? [])
        .filter((k): k is { pagina: string; soort: BronSoort } => typeof k.pagina === 'string' && /^https?:\/\//.test(k.pagina) && (k.soort === 'maker' || k.soort === 'eu_winkel') && !/elingscraftbeer/i.test(k.pagina))
        .sort((a, b) => VOLGORDE.indexOf(a.soort) - VOLGORDE.indexOf(b.soort))
        .slice(0, 6);
    return { kandidaten, tokens, zoekopdrachten, ruweTekst: tekst.slice(-400) };
}

/** Claude zegt ja of nee: zelfde bier, voorkant, EU-inhoud. Geen beschrijving. */
export async function bevestig(foto: Buffer, g: Gezocht, anthropic: Anthropic): Promise<{ ok: boolean; clZichtbaar: boolean; reden: string; tokens: { in: number; uit: number } }> {
    const jpg = await sharp(foto).flatten({ background: '#ffffff' }).resize({ height: 900, withoutEnlargement: true }).jpeg({ quality: 88 }).toBuffer();
    const r = await anthropic.messages.create({
        model: FOTOZOEKER_MODEL,
        max_tokens: 200,
        messages: [{ role: 'user', content: [
            { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: jpg.toString('base64') } },
            { type: 'text', text: `Is this the front of the ${g.verpakking === 'blik' ? 'can' : 'bottle'} of "${g.naam}" by "${g.brouwerij}"? Answer ONLY with JSON: {"zelfde_bier": true|false, "voorkant": true|false, "oz_of_pint": true|false, "cl_zichtbaar": true|false}. oz_of_pint = a volume in ounces or pints is printed. cl_zichtbaar = "${g.inhoudCl}cl", "${g.inhoudCl} cl" or "${g.inhoudCl * 10} ml" is printed.` },
        ] }],
    });
    const tekst = r.content.map((c) => (c.type === 'text' ? c.text : '')).join('');
    const j = json<{ zelfde_bier?: boolean; voorkant?: boolean; oz_of_pint?: boolean; cl_zichtbaar?: boolean }>(tekst, '{', '}');
    const tokens = { in: r.usage.input_tokens, uit: r.usage.output_tokens };
    if (!j) return { ok: false, clZichtbaar: false, reden: 'geen antwoord', tokens };
    const reden = !j.zelfde_bier ? 'ander bier' : !j.voorkant ? 'niet de voorkant' : j.oz_of_pint ? 'Amerikaans blik (oz/pint)' : 'goed';
    return { ok: reden === 'goed', clZichtbaar: !!j.cl_zichtbaar, reden, tokens };
}

/** Hooguit zoveel foto's laat de Fotozoeker door Claude bevestigen (kosten). */
export const MAX_BEVESTIGINGEN = 3;

export async function zoekBronfoto(g: Gezocht, h: Hulp = {}): Promise<ZoekVerslag> {
    const anthropic = h.anthropic ?? new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
    const haal = h.haal ?? standaardHaal;
    const geprobeerd: ZoekVerslag['geprobeerd'] = [];
    const tokens = { in: 0, uit: 0 };
    const tel = (t: { in: number; uit: number }) => { tokens.in += t.in; tokens.uit += t.uit; };
    let bevestigd = 0;

    const probeer = async (pagina: string, fotoUrl: string, soort: BronSoort): Promise<Bronkeuze | null> => {
        const res = await haal(fotoUrl).catch(() => null);
        if (!res?.ok) { geprobeerd.push({ url: fotoUrl, reden: `niet te laden (${res?.status ?? 'fout'})` }); return null; }
        const foto = Buffer.from(await res.arrayBuffer());
        const code = await fotoBruikbaar(foto, g);
        if (!code.ok) { geprobeerd.push({ url: fotoUrl, reden: code.reden }); return null; }
        if (bevestigd >= MAX_BEVESTIGINGEN) { geprobeerd.push({ url: fotoUrl, reden: 'bevestigingen op' }); return null; }
        bevestigd++;
        const b = await bevestig(foto, g, anthropic);
        tel(b.tokens);
        if (!b.ok) { geprobeerd.push({ url: fotoUrl, reden: b.reden }); return null; }
        return { soort, pagina, fotoUrl, foto, clZichtbaar: b.clZichtbaar, reden: soort === 'elings' ? 'laatste keus: Elings' : `gevonden bij ${soort === 'maker' ? 'de maker' : 'een EU-winkel'}` };
    };

    const z = await zoekPaginas(g, anthropic);
    tel(z.tokens);
    if (!z.kandidaten.length) geprobeerd.push({ url: '(zoektocht)', reden: `geen pagina's: ${z.ruweTekst}` });
    for (const k of z.kandidaten) {
        const res = await haal(k.pagina).catch(() => null);
        if (!res?.ok) { geprobeerd.push({ url: k.pagina, reden: `pagina niet te laden (${res?.status ?? 'fout'})` }); continue; }
        const fotos = fotosVanPagina(await res.text(), k.pagina);
        if (!fotos.length) geprobeerd.push({ url: k.pagina, reden: 'geen productfoto op de pagina' });
        for (const f of fotos.slice(0, 4)) {
            const keuze = await probeer(k.pagina, f, k.soort);
            if (keuze) return { keuze, geprobeerd, tokens, zoekopdrachten: z.zoekopdrachten };
        }
    }
    const e = h.elings ? await h.elings().catch(() => null) : null;
    if (e) {
        const keuze = await probeer(e.pagina, e.fotoUrl, 'elings');
        if (keuze) return { keuze, geprobeerd, tokens, zoekopdrachten: z.zoekopdrachten };
    }
    return { keuze: null, geprobeerd, tokens, zoekopdrachten: z.zoekopdrachten };
}
