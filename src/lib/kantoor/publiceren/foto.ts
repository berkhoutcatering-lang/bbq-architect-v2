/**
 * De winkelfoto van een bier. Zonder AI-beeld: de code zet een echte foto of het echte etiket op de vaste plank.
 *  1. Ligt er al een etiket of los product (studio_etiketten), dan maakt de code daar de foto van. Een herbestelling kost dus niets.
 *  2. Anders zoekt de Beeldzoeker een grote packshot, knipt de code het blik of de fles los en zet hem op de plank.
 *  3. De Keurmeester legt de foto naast wat we zeker weten: naam, inhoud, alcohol. Twijfel is nee.
 * Hooguit twee pogingen per bier; daarna vraagt het kantoor Mathijs om een foto.
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import Anthropic from '@anthropic-ai/sdk';
import sharp from 'sharp';
import type { SupabaseClient } from '@supabase/supabase-js';
import { fotoBasis } from '@/lib/souschef/productfoto';
import { fotoOpslagSchema, type FotoOpslag } from '@/lib/winkel/productsoorten';
import { welkBlik, welkeFles } from '../studio/fotograaf';
import { zoekViaBeelden } from '../studio/keten/beeldzoeker';
import { knipBron } from '../studio/keten/knipper';
import { KEURMEESTER_MODEL } from '../studio/keten/keurmeester';
import { blikOpPlank, opPlank, strak } from '../studio/keten/opPlank';
import type { BasisId } from '../studio/keten/plakker';

export interface Etiketrij {
    product_id: string; soort: 'blik' | 'fles'; basis: string | null; pad: string; inhoud_cl: number | string; hoogte_cm: number | string; diameter_cm: number | string;
    variant: string; bron_url: string | null; stand: string; reden: string | null;
}
export const ETIKET = 'product_id, soort, basis, pad, inhoud_cl, hoogte_cm, diameter_cm, variant, bron_url, stand, reden';
export const MAX_POGINGEN = 2;
const PRIVE = 'kantoor-concepten';

async function leesPad(sb: SupabaseClient, orgId: string, pad: string): Promise<Buffer> {
    if (pad.startsWith('app:studio/')) return readFile(join(process.cwd(), 'public', pad.slice(4)));
    const m = /^opslag:([a-z-]+)\/(.+)$/.exec(pad);
    if (!m || m[1] !== PRIVE || !m[2].startsWith(`${orgId}/`)) throw new Error('de foto staat niet in de map van dit bedrijf');
    const { data, error } = await sb.storage.from(m[1]).download(m[2]);
    if (error || !data) throw new Error(`etiket ophalen: ${error?.message ?? 'leeg'}`);
    return Buffer.from(await data.arrayBuffer());
}

/** De foto op de plank (PNG 1024 × 1536). Gratis en altijd hetzelfde. */
export async function maakFoto(sb: SupabaseClient, orgId: string, e: Etiketrij): Promise<Buffer> {
    const bron = await leesPad(sb, orgId, e.pad);
    if (e.basis) return blikOpPlank(bron, e.basis as BasisId);
    return opPlank(await strak(bron), { hoogteCm: Number(e.hoogte_cm), diameterCm: Number(e.diameter_cm) }, e.soort === 'blik');
}

/** In webp-maten naar de openbare fotobucket. tijd: dezelfde bron geeft dezelfde bestandsnaam. */
export async function bewaarFoto(sb: SupabaseClient, orgId: string, p: { slug: string | null; naam: string }, png: Buffer, tijd: number): Promise<FotoOpslag> {
    const { maakWebpVersies } = await import('@/lib/souschef/productfotoServer');
    const versies = await maakWebpVersies(png);
    if (!versies.length) throw new Error('de foto is niet te lezen of te klein');
    const basis = fotoBasis(orgId, p.slug, p.naam, tijd), grootste = versies.at(-1)!;
    for (const v of versies) {
        const { error } = await sb.storage.from('winkel-fotos').upload(`${basis}-${v.w}.webp`, v.data, { contentType: 'image/webp', upsert: true });
        if (error) throw new Error(`foto bewaren: ${error.message}`);
    }
    return fotoOpslagSchema.parse({ basis, breedte: grootste.w, hoogte: grootste.h, maten: versies.map(({ w, h }) => ({ w, h })), formaten: ['webp'] });
}

/* ---------- Keuren ---------- */

export interface Fotooordeel { zelfde_bier: boolean; naam_gelezen: string; inhoud_gelezen: string | null; alcohol_gelezen: number | null; oz_of_pint: boolean; watermerk: boolean; iets_ervoor: boolean; scherp: number; echt: number; gebreken: string[] }
export interface Fotowens { naam: string; brouwerij: string; inhoudCl: number; alcoholPct: number | null }

/** Zuiver: wat de Keurmeester zag, tegen wat we zeker weten. */
export function fotoFouten(o: Partial<Fotooordeel> | null, w: Fotowens): string[] {
    if (!o) return ['de keuring gaf geen antwoord'];
    const f: string[] = [];
    if (o.zelfde_bier !== true) f.push(`op het etiket staat iets anders${o.naam_gelezen ? ` (${String(o.naam_gelezen).slice(0, 60)})` : ''}`);
    if (o.oz_of_pint !== false) f.push('er staan ounces of pints op: dat is een Amerikaans blik');
    if (o.watermerk !== false) f.push('er staat een watermerk of winkelnaam in');
    if (o.iets_ervoor !== false) f.push('er staat iets voor het product');
    if (typeof o.alcohol_gelezen === 'number' && w.alcoholPct !== null && Math.abs(o.alcohol_gelezen - w.alcoholPct) > 0.15) f.push(`op het etiket staat ${String(o.alcohol_gelezen).replace('.', ',')}% alcohol`);
    const cl = clUit(o.inhoud_gelezen ?? null);
    if (cl !== null && Math.abs(cl - w.inhoudCl) > 0.6) f.push(`op het etiket staat ${String(cl).replace('.', ',')} cl`);
    if (!(Number(o.scherp) >= 80)) f.push('de foto is niet scherp genoeg');
    if (!(Number(o.echt) >= 80)) f.push('de foto ziet er niet echt uit');
    return f;
}
/** '330 ml', '33cl', '0,33 L' → 33. */
export function clUit(t: string | null): number | null {
    const m = /(\d+(?:[.,]\d+)?)\s*(ml|cl|l)\b/i.exec(t ?? '');
    if (!m) return null;
    const n = Number(m[1].replace(',', '.')), maat = m[2].toLowerCase();
    return Math.round((maat === 'ml' ? n / 10 : maat === 'l' ? n * 100 : n) * 10) / 10;
}

const TOOL: Anthropic.Tool = {
    name: 'keuring', description: 'Wat er op de foto te zien is.',
    input_schema: {
        type: 'object',
        properties: {
            zelfde_bier: { type: 'boolean', description: 'Naam, merk en variant op het etiket zijn precies het gevraagde bier' },
            naam_gelezen: { type: 'string', description: 'De biernaam, letter voor letter van het etiket gelezen' },
            inhoud_gelezen: { type: ['string', 'null'] }, alcohol_gelezen: { type: ['number', 'null'] },
            oz_of_pint: { type: 'boolean' }, watermerk: { type: 'boolean' }, iets_ervoor: { type: 'boolean' },
            scherp: { type: 'integer', minimum: 0, maximum: 100 }, echt: { type: 'integer', minimum: 0, maximum: 100 },
            gebreken: { type: 'array', items: { type: 'string' }, maxItems: 4 },
        },
        required: ['zelfde_bier', 'naam_gelezen', 'inhoud_gelezen', 'alcohol_gelezen', 'oz_of_pint', 'watermerk', 'iets_ervoor', 'scherp', 'echt', 'gebreken'],
    },
};

export async function keurFoto(png: Buffer, w: Fotowens, anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY })): Promise<{ fouten: string[]; tokens: { in: number; uit: number } }> {
    const jpg = await sharp(png).jpeg({ quality: 92 }).toBuffer();
    const r = await anthropic.messages.create({
        model: KEURMEESTER_MODEL, max_tokens: 700, tools: [TOOL], tool_choice: { type: 'auto' },
        messages: [{ role: 'user', content: [
            { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: jpg.toString('base64') } },
            { type: 'text', text: `You inspect the product photo of one beer for a small shop. The product stands on a wooden shelf in front of a green wall.

Wanted beer: ${JSON.stringify({ brewery: w.brouwerij, name: w.naam })}

Read the label letter by letter. Breweries have look-alike variants (another style, year, fruit or colour); any other variant means zelfde_bier false. When in doubt: false.
- oz_of_pint: the label shows fl oz or pints.
- watermerk: a watermark, shop name, badge or text overlay that is not part of the label.
- iets_ervoor: a hand, glass or object in front of the product.
- scherp 0-100: how readable the large text is. echt 0-100: how much it looks like a real, unedited photo (lower for cut-out edges, a halo, stretched label, invented letters or a floating product).
- gebreken: short Dutch notes on flaws only.
Report with the tool "keuring".` },
        ] }],
    });
    const blok = r.content.find((c) => c.type === 'tool_use');
    return { fouten: fotoFouten(blok?.type === 'tool_use' ? blok.input as Partial<Fotooordeel> : null, w), tokens: { in: r.usage.input_tokens, uit: r.usage.output_tokens } };
}

/* ---------- Zoeken ---------- */

export type Zoekuitslag = { gevonden: true; rij: Omit<Etiketrij, 'product_id'>; foto: Buffer; tokens: { in: number; uit: number } } | { gevonden: false; reden: string; tokens: { in: number; uit: number } };

/** Eén poging: zoeken, losknippen, op de plank, keuren. Bewaart alleen het losse product (privé), en alleen als het goed is. */
export async function zoekFoto(sb: SupabaseClient, orgId: string, productId: string, w: Fotowens & { verpakking: 'blik' | 'fles' }): Promise<Zoekuitslag> {
    const z = await zoekViaBeelden({ brouwerij: w.brouwerij, naam: w.naam, inhoudCl: w.inhoudCl, verpakking: w.verpakking });
    if (!z.keuze) return { gevonden: false, reden: 'geen goede foto gevonden op internet', tokens: z.tokens };
    const los = await knipBron(z.keuze.foto, w.verpakking);
    if (!los) return { gevonden: false, reden: 'de gevonden foto was niet los te knippen', tokens: z.tokens };
    const maat = w.verpakking === 'blik' ? welkBlik(w.inhoudCl, los.hoogte / los.breedte) : welkeFles(w.inhoudCl);
    const png = await sharp(los.data, { raw: { width: los.breedte, height: los.hoogte, channels: 4 } }).png().toBuffer();
    const foto = await opPlank(await strak(png), { hoogteCm: maat.hoogteMm / 10, diameterCm: maat.diameterMm / 10 }, w.verpakking === 'blik');
    const k = await keurFoto(foto, w), tokens = { in: z.tokens.in + k.tokens.in, uit: z.tokens.uit + k.tokens.uit };
    if (k.fouten.length) return { gevonden: false, reden: k.fouten.join('; '), tokens };
    const pad = `${orgId}/studio/${productId}.png`;
    const { error } = await sb.storage.from(PRIVE).upload(pad, png, { contentType: 'image/png', upsert: true });
    if (error) throw new Error(`los product bewaren: ${error.message}`);
    return {
        gevonden: true, foto, tokens,
        rij: { soort: w.verpakking, basis: null, pad: `opslag:${PRIVE}/${pad}`, inhoud_cl: w.inhoudCl, hoogte_cm: maat.hoogteMm / 10, diameter_cm: maat.diameterMm / 10, variant: 'EU', bron_url: z.keuze.pagina.slice(0, 500), stand: 'goedgekeurd', reden: null },
    };
}
