/**
 * Beeldzoeker (deel van de Fotozoeker): zoekt zoals Mathijs het zelf doet, in
 * Google Afbeeldingen (via Serper), en kiest op het oog.
 *
 *  1. Serper: Google Afbeeldingen voor "<brouwerij> <naam> <cl>cl", NL en VK.
 *  2. Code (gratis): te klein, geen lichte achtergrond, niet uit te knippen of
 *     verkeerde vorm valt af.
 *  3. Claude (één aanroep): krijgt één overzichtsblad met de overgebleven foto's,
 *     genummerd, en kiest: het juiste bier (ook de juiste variant), recht van
 *     voren, geen watermerk, liever een echte foto dan een render, liefst groot.
 *     Hij beschrijft geen etiket; hij kiest alleen een nummer.
 */
import Anthropic from '@anthropic-ai/sdk';
import sharp from 'sharp';
import { fotoBruikbaar, type BronSoort, type Gezocht } from './fotozoeker';

export const BEELDKIEZER_MODEL = 'claude-sonnet-5-5';
/** Serper: ongeveer $0,001 per zoekopdracht (prijs per 1.000 tussen $0,30 en $1,00). */
export const SERPER_PRIJS_USD = 0.001;

export interface SerperBeeld { title?: string; imageUrl?: string; imageWidth?: number; imageHeight?: number; domain?: string; link?: string; source?: string }
export interface Beeldkandidaat { fotoUrl: string; pagina: string; domein: string; titel: string; breedte: number; hoogte: number }

const WEG = /(untappd|instagram|facebook|fbcdn|pinterest|pinimg|tiktok|x\.com|twitter|reddit|ebay|amazon|aliexpress|youtube|ytimg|elingscraftbeer)/i;

/** Uit de Serper-resultaten: alleen grote foto's van gewone winkels of de maker, uniek. */
export function kandidatenUitSerper(beelden: SerperBeeld[], minHoogte = 700): Beeldkandidaat[] {
    const uit: Beeldkandidaat[] = [];
    const gezien = new Set<string>();
    for (const b of beelden) {
        if (!b.imageUrl || !/^https?:\/\//.test(b.imageUrl)) continue;
        const domein = (b.domain ?? (() => { try { return new URL(b.link ?? b.imageUrl!).hostname; } catch { return ''; } })()).replace(/^www\./, '');
        if (WEG.test(domein) || WEG.test(b.imageUrl)) continue;
        if ((b.imageHeight ?? 0) < minHoogte) continue;
        const sleutel = b.imageUrl.split('?')[0];
        if (gezien.has(sleutel)) continue;
        gezien.add(sleutel);
        uit.push({ fotoUrl: b.imageUrl, pagina: b.link ?? b.imageUrl, domein, titel: (b.title ?? '').slice(0, 120), breedte: b.imageWidth ?? 0, hoogte: b.imageHeight ?? 0 });
    }
    return uit;
}

export async function zoekBeeldenSerper(q: string, land: 'nl' | 'gb', haal: typeof fetch = fetch): Promise<SerperBeeld[]> {
    const sleutel = process.env.SERPER_API_KEY;
    if (!sleutel) throw new Error('SERPER_API_KEY ontbreekt');
    const res = await haal('https://google.serper.dev/images', {
        method: 'POST',
        headers: { 'X-API-KEY': sleutel, 'content-type': 'application/json' },
        body: JSON.stringify({ q, gl: land, hl: land === 'nl' ? 'nl' : 'en', num: 40 }),
        signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) throw new Error(`Serper ${res.status}`);
    const j = (await res.json()) as { images?: SerperBeeld[] };
    return j.images ?? [];
}

/**
 * Een label zonder lettertype (de server heeft er geen): cijfers als 7 segmenten,
 * "R" als vaste vorm. 64 × 64 px, witte tekens op een gekleurd vlak.
 */
export function labelSvg(tekst: string, kleur: string): string {
    const SEG: Record<string, string> = { '0': 'abcdef', '1': 'bc', '2': 'abged', '3': 'abgcd', '4': 'fgbc', '5': 'afgcd', '6': 'afgcde', '7': 'abc', '8': 'abcdefg', '9': 'abcfgd' };
    const tekens = tekst.split('');
    const bw = 20, bh = 36, d = 5, gap = 6;
    const totaal = tekens.length * bw + (tekens.length - 1) * gap;
    let x = (64 - totaal) / 2;
    const y = 14;
    const rects: string[] = [];
    for (const t of tekens) {
        if (t === 'R') {
            rects.push(`<path d="M${x} ${y + bh} V${y} H${x + bw - 4} Q${x + bw} ${y} ${x + bw} ${y + 5} V${y + bh / 2 - 5} Q${x + bw} ${y + bh / 2} ${x + bw - 4} ${y + bh / 2} H${x} M${x + 6} ${y + bh / 2} L${x + bw} ${y + bh}" stroke="#fff" stroke-width="${d}" fill="none"/>`);
        } else {
            const s = SEG[t] ?? '';
            const h2 = bh / 2;
            const seg: Record<string, [number, number, number, number]> = {
                a: [x, y, bw, d], g: [x, y + h2 - d / 2, bw, d], d: [x, y + bh - d, bw, d],
                f: [x, y, d, h2], b: [x + bw - d, y, d, h2], e: [x, y + h2, d, h2], c: [x + bw - d, y + h2, d, h2],
            };
            for (const k of s) { const [rx, ry, rw, rh] = seg[k]; rects.push(`<rect x="${rx}" y="${ry}" width="${rw}" height="${rh}" fill="#fff"/>`); }
        }
        x += bw + gap;
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" rx="10" fill="${kleur}"/>${rects.join('')}</svg>`;
}

/** Eén overzichtsblad: foto's op wit, elk met een groot nummer, 3 per rij. */
export async function overzichtsblad(fotos: Buffer[], tegel = 420, voorbeeld?: Buffer): Promise<Buffer> {
    const kol = 3, marge = 10;
    // het voorbeeld (R) staat als eerste tegel, met een rood label
    const alle = voorbeeld ? [voorbeeld, ...fotos] : fotos;
    const rijen = Math.ceil(alle.length / kol);
    const W = kol * (tegel + marge) + marge, H = rijen * (tegel + marge) + marge;
    const lagen: sharp.OverlayOptions[] = [];
    for (let i = 0; i < alle.length; i++) {
        const x = marge + (i % kol) * (tegel + marge), y = marge + Math.floor(i / kol) * (tegel + marge);
        const t = await sharp(alle[i]).flatten({ background: '#ffffff' }).resize(tegel, tegel, { fit: 'contain', background: '#ffffff' }).png().toBuffer();
        const label = voorbeeld ? (i === 0 ? 'R' : String(i)) : String(i + 1);
        const kleur = voorbeeld && i === 0 ? '#c0141c' : '#111';
        lagen.push({ input: t, left: x, top: y });
        if (voorbeeld && i === 0) lagen.push({ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${tegel}" height="${tegel}"><rect x="3" y="3" width="${tegel - 6}" height="${tegel - 6}" fill="none" stroke="#c0141c" stroke-width="6"/></svg>`), left: x, top: y });
        lagen.push({ input: Buffer.from(labelSvg(label, kleur)), left: x + 6, top: y + 6 });
    }
    return sharp({ create: { width: W, height: H, channels: 3, background: '#d8d8d8' } }).composite(lagen).jpeg({ quality: 85 }).toBuffer();
}

export interface Keuze { nummer: number | null; echteFoto: boolean; reden: string }

export async function kiesBeeld(blad: Buffer, aantal: number, g: Zoekvraag, anthropic: Anthropic, metVoorbeeld = false): Promise<{ keuze: Keuze; tokens: { in: number; uit: number } }> {
    const r = await anthropic.messages.create({
        model: BEELDKIEZER_MODEL,
        max_tokens: 500,
        tools: [KEUZE_TOOL],
        tool_choice: { type: 'auto' },
        messages: [{ role: 'user', content: [
            { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: blad.toString('base64') } },
            { type: 'text', text: `The sheet shows ${aantal} numbered product photos found online, 3 per row, numbered 1 to ${aantal} in reading order (left to right, top to bottom)${metVoorbeeld ? '. Before them, the very first tile (red frame, label R) is a reference picture from our supplier of exactly the right beer; it is not a candidate' : ''}. We need ONE source photo of: brewery "${g.brouwerij}", beer "${g.volledigeNaam ?? g.naam}"${g.stijl ? ` (${g.stijl})` : ''}, ${g.inhoudCl} cl ${g.verpakking === 'blik' ? 'can' : 'bottle'}.

Pick the best numbered candidate:
- It must be exactly this beer${metVoorbeeld ? ': the same label design, colours and beer name as R' : ''}. Breweries often have look-alike variants with another colour or style name (for example a green or gold version): reject those.
- One single product (no multipack or box), straight from the front, fully visible, on a plain light background.
- No watermark, logo or text overlay on or around the product, nothing in front of it.
- A real photograph beats a 3D render or mock-up. If only renders fit, pick the best render and set echte_foto false.
- Among equals, the larger and sharper one. Reject versions with ounces or pints on the label.

Report with the tool "keuze" (nummer null if none fits).` },
        ] }],
    });
    const tokens = { in: r.usage.input_tokens, uit: r.usage.output_tokens };
    const blok = r.content.find((c) => c.type === 'tool_use');
    let j = (blok && blok.type === 'tool_use' ? blok.input : null) as { nummer?: number | null; echte_foto?: boolean; reden?: string } | null;
    if (!j) {
        const tekst = r.content.map((c) => (c.type === 'text' ? c.text : '')).join('');
        try { j = JSON.parse(tekst.slice(tekst.indexOf('{'), tekst.lastIndexOf('}') + 1)); } catch { j = null; }
    }
    if (!j) return { keuze: { nummer: null, echteFoto: false, reden: 'geen leesbaar antwoord' }, tokens };
    const n = typeof j.nummer === 'number' && j.nummer >= 1 && j.nummer <= aantal ? j.nummer : null;
    return { keuze: { nummer: n, echteFoto: j.echte_foto === true, reden: String(j.reden ?? '') }, tokens };
}

const KEUZE_TOOL: Anthropic.Tool = {
    name: 'keuze',
    description: 'De gekozen bronfoto.',
    input_schema: {
        type: 'object',
        properties: {
            nummer: { type: ['integer', 'null'], description: 'Nummer van de gekozen foto, of null' },
            echte_foto: { type: 'boolean' },
            reden: { type: 'string', description: 'Korte reden in het Nederlands' },
        },
        required: ['nummer', 'echte_foto', 'reden'],
    },
};

export interface BeeldVerslag {
    keuze: { soort: BronSoort; pagina: string; fotoUrl: string; foto: Buffer; echteFoto: boolean; reden: string } | null;
    geprobeerd: { url: string; reden: string }[];
    tokens: { in: number; uit: number };
    zoekopdrachten: number;
    blad?: Buffer;
}

/** Hooguit zoveel foto's op het overzichtsblad. */
export const MAX_OP_BLAD = 9;

export type Zoekvraag = Gezocht & { stijl?: string | null; volledigeNaam?: string | null; voorbeeld?: Buffer | null };

/** Volledige naam uit de Elings-code: "basqueland-hero-hazy-ipa-blik-24x33cl-006688" → "hero hazy ipa". */
export function naamUitHandle(handle: string, brouwerij: string): string | null {
    const merk = brouwerij.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    const m = handle.toLowerCase().match(/^(.*?)-(blik|fles|fust)-/);
    if (!m) return null;
    let naam = m[1];
    for (const deel of [merk, ...merk.split('-')]) if (deel && naam.startsWith(`${deel}-`)) naam = naam.slice(deel.length + 1);
    while (/^(brewing|brewery|brouwerij|brew|co|company)-/.test(naam)) naam = naam.replace(/^(brewing|brewery|brouwerij|brew|co|company)-/, '');
    return naam ? naam.replace(/-/g, ' ') : null;
}

export async function zoekViaBeelden(g: Zoekvraag, h: { anthropic?: Anthropic; haal?: typeof fetch } = {}): Promise<BeeldVerslag> {
    const anthropic = h.anthropic ?? new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
    const haal = h.haal ?? fetch;
    const geprobeerd: BeeldVerslag['geprobeerd'] = [];
    const naam = g.volledigeNaam ?? g.naam;
    const vraag = `${g.brouwerij} ${naam} ${g.inhoudCl}cl ${g.verpakking === 'blik' ? 'blik' : 'fles'}`;
    const lijsten = await Promise.all([zoekBeeldenSerper(vraag, 'nl', haal), zoekBeeldenSerper(`${g.brouwerij} ${naam} ${g.verpakking === 'blik' ? 'can' : 'bottle'}`, 'gb', haal)]);
    const kandidaten = kandidatenUitSerper([...lijsten[0], ...lijsten[1]]).slice(0, 20);
    if (!kandidaten.length) geprobeerd.push({ url: '(Google Afbeeldingen)', reden: 'geen grote foto\'s gevonden' });

    // downloaden en code-keuring, tegelijk
    const goed: { k: Beeldkandidaat; foto: Buffer }[] = [];
    await Promise.all(kandidaten.map(async (k) => {
        const res = await haal(k.fotoUrl, { headers: { 'user-agent': 'Mozilla/5.0 (HopBites-BBQArchitect Fotozoeker)' }, signal: AbortSignal.timeout(12000) }).catch(() => null);
        if (!res?.ok) { geprobeerd.push({ url: k.fotoUrl, reden: `niet te laden (${res?.status ?? 'fout'})` }); return; }
        const foto = Buffer.from(await res.arrayBuffer());
        const c = await fotoBruikbaar(foto, g).catch(() => ({ ok: false, reden: 'geen beeld' }));
        if (!c.ok) { geprobeerd.push({ url: k.fotoUrl, reden: c.reden }); return; }
        goed.push({ k, foto });
    }));
    // grootste eerst, zodat de beste kandidaten op het blad komen
    goed.sort((a, b) => b.k.hoogte - a.k.hoogte);
    const op = goed.slice(0, MAX_OP_BLAD);
    const zoekopdrachten = 2;
    if (!op.length) return { keuze: null, geprobeerd, tokens: { in: 0, uit: 0 }, zoekopdrachten };

    const blad = await overzichtsblad(op.map((o) => o.foto), 420, g.voorbeeld ?? undefined);
    const { keuze, tokens } = await kiesBeeld(blad, op.length, g, anthropic, !!g.voorbeeld);
    if (!keuze.nummer) { geprobeerd.push({ url: '(overzichtsblad)', reden: `Claude koos geen enkele: ${keuze.reden}` }); return { keuze: null, geprobeerd, tokens, zoekopdrachten, blad }; }
    const gekozen = op[keuze.nummer - 1];
    const merk = g.brouwerij.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8);
    const soort: BronSoort = merk && gekozen.k.domein.replace(/[^a-z0-9]/g, '').includes(merk) ? 'maker' : 'eu_winkel';
    return {
        keuze: { soort, pagina: gekozen.k.pagina, fotoUrl: gekozen.k.fotoUrl, foto: gekozen.foto, echteFoto: keuze.echteFoto, reden: keuze.reden },
        geprobeerd, tokens, zoekopdrachten, blad,
    };
}
