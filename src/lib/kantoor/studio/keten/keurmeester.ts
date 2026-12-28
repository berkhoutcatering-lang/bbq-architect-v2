/**
 * Keurmeester. Eerst de code (gratis, meet): maat, plek, tafelblad, of Gemini
 * het product herkenbaar liet staan, of het etiket nog gelijk is aan de bron
 * en of er glans over de tekst ligt. Dan Claude (beeld): druppels, glans,
 * echtheid, leesbaarheid, en of het etiket gelijk is aan de bron.
 * Claude beschrijft het etiket niet: hij vergelijkt alleen foto met bron.
 */
import Anthropic from '@anthropic-ai/sdk';
import sharp from 'sharp';
import { KEUR_REGELS, VOET_OP } from '../fotograaf';
import { BEELD, type Opzet } from './opzetter';
import { TAFEL_MAX, type Rechtgezet } from './rechtzetter';

export const KEUR = {
    ...KEUR_REGELS,
    /** Hoe goed de vorm van Gemini op de opzet moet passen, anders is zijn licht niet te vertrouwen. */
    uitlijningMin: 0.45,
    /** Hoeveel Gemini mag in- of uitzoomen voordat we zijn licht niet meer vertrouwen. */
    schaalMaxPct: 15,
    /** Etiket: detail van foto en bron moet zo gelijk zijn (0–1). */
    etiketGelijkMin: 0.9,
    /** Tafelrand mag zoveel van de set afwijken (deel van de hoogte). */
    tafelMax: TAFEL_MAX,
    /** Etiket dat in de bron al zo licht is, is wit bedrukt: helder wit is daar geen verlies. */
    witInBron: 230,
} as const;

/**
 * Uitgebeten = kleur of tekening die door de glans wit wordt. Wit dat in de bron
 * al wit is (Hero: helderheid 248) verliest niets en telt niet mee. Verdwijnen er
 * lichte letters in, dan vangt etiketGelijk dat.
 */
export const isUitgebeten = (foto: number, bron: number): boolean => foto >= 253 && bron < KEUR.witInBron;

export interface Metingen {
    vulPct: number; voetPct: number; uitlijning: number; schaalPct: number;
    etiketGelijk: number; glansPct: number; tafelAfwijking: number;
    /** Hoe de Rechtzetter de foto maakte. */
    manier?: Rechtgezet['manier'];
}
export interface Oordeel { leesbaarheid: number; druppels: number; glans: number; echtheid: number; etiket_gelijk: boolean; verschillen: string[] }
export interface Keuring { goed: boolean; fouten: string[]; metingen: Metingen; oordeel?: Oordeel }

/**
 * Detail (hoogdoorlaat) van de log-helderheid: licht vermenigvuldigt, dus in log
 * valt zacht licht weg en tellen alleen letters, lijnen en uitgebeten wit.
 */
async function detail(png: Buffer, b: number, h: number): Promise<{ d: Float32Array; a: Uint8Array; y: Float32Array }> {
    const { data } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const n = b * h, y = new Float32Array(n), a = new Uint8Array(n), l = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
        y[i] = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
        a[i] = data[i * 4 + 3];
        l[i] = Math.round(Math.log1p(y[i]) * (255 / Math.log1p(255)));
    }
    const { data: vaag, info } = await sharp(Buffer.from(l), { raw: { width: b, height: h, channels: 1 } }).blur(4).raw().toBuffer({ resolveWithObject: true });
    const d = new Float32Array(n);
    for (let i = 0; i < n; i++) d[i] = l[i] - vaag[i * info.channels];
    return { d, a, y };
}

/** Code-metingen (gratis). */
export async function meet(op: Opzet, r: Rechtgezet): Promise<Metingen> {
    const { b, h } = op.kader;
    const [bron, foto] = await Promise.all([detail(op.laag, b, h), detail(r.product, b, h)]);
    // etiketvlak: het midden van de romp (rand en deksel tellen niet)
    let sab = 0, saa = 0, sbb = 0, label = 0, verbrand = 0;
    for (let y = Math.round(h * 0.15); y < Math.round(h * 0.88); y++) for (let x = Math.round(b * 0.18); x < Math.round(b * 0.82); x++) {
        const i = y * b + x;
        if (bron.a[i] < 250) continue;
        // Glas en kroonkurk van een fles komen uit de foto van het model: die horen niet gelijk te zijn aan de bron.
        if (op.verpakking === 'fles' && r.uitBron && r.uitBron[i] < 0.5) continue;
        const p = bron.d[i], q = foto.d[i];
        sab += p * q; saa += p * p; sbb += q * q;
        label++;
        if (isUitgebeten(foto.y[i], bron.y[i])) verbrand++;
    }
    const H = BEELD.hoogte;
    return {
        vulPct: +((h / H) * 100).toFixed(1),
        voetPct: +(((op.kader.y + h) / H) * 100).toFixed(1),
        uitlijning: r.uitlijning.gelijk,
        schaalPct: +(((r.uitlijning.sx + r.uitlijning.sy) / 2 - 1) * 100).toFixed(1),
        etiketGelijk: saa && sbb ? +(sab / Math.sqrt(saa * sbb)).toFixed(3) : 0,
        glansPct: label ? +((verbrand / label) * 100).toFixed(1) : 100,
        tafelAfwijking: +Math.max(Math.abs(r.tafel.foto.achter - r.tafel.set.achter), Math.abs(r.tafel.foto.voor - r.tafel.set.voor)).toFixed(4),
        manier: r.manier,
    };
}

export function foutenUitMetingen(m: Metingen, doelVulPct: number): string[] {
    const f: string[] = [];
    if (Math.abs(m.vulPct - doelVulPct) / doelVulPct > KEUR.maatAfwijkingMaxPct / 100) f.push(`Maat: vult ${m.vulPct}%, moet ${doelVulPct}% zijn.`);
    if (Math.abs(m.voetPct / 100 - VOET_OP) > 0.005) f.push(`Plek: voet op ${m.voetPct}%, moet ${VOET_OP * 100}% zijn.`);
    if (m.uitlijning < KEUR.uitlijningMin) f.push(`Gemini veranderde de vorm te veel (gelijk ${m.uitlijning}); zijn licht is niet te vertrouwen.`);
    if (Math.abs(m.schaalPct) > KEUR.schaalMaxPct) f.push(`Gemini zoomde ${m.schaalPct}%; te veel.`);
    if (m.etiketGelijk < KEUR.etiketGelijkMin) f.push(`Etiket wijkt af van de bron (gelijk ${m.etiketGelijk}).`);
    if (m.glansPct > KEUR.glansOpTekstMaxPct) f.push(`Glans: ${m.glansPct}% van het etiket is wit uitgebeten.`);
    if (m.tafelAfwijking > KEUR.tafelMax) f.push(`Tafelblad staat niet recht (afwijking ${(m.tafelAfwijking * 100).toFixed(2)}%).`);
    return f;
}

export const KEURMEESTER_MODEL = 'claude-sonnet-5-5';

/** Claude kijkt naar de foto naast de bron. Geeft scores, geen omschrijving van het etiket. */
export async function beoordeel(foto: Buffer, bron: Buffer, opties: { anthropic?: Anthropic } = {}): Promise<{ oordeel: Oordeel | null; tokens: { in: number; uit: number } }> {
    const anthropic = opties.anthropic ?? new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
    const [f, b] = await Promise.all([
        sharp(foto).resize({ height: 1500 }).jpeg({ quality: 88 }).toBuffer(),
        sharp(bron).flatten({ background: '#ffffff' }).resize({ height: 1000, withoutEnlargement: true }).jpeg({ quality: 90 }).toBuffer(),
    ]);
    const r = await anthropic.messages.create({
        model: KEURMEESTER_MODEL,
        max_tokens: 800,
        tools: [OORDEEL_TOOL],
        tool_choice: { type: 'auto' },
        messages: [{ role: 'user', content: [
            { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: f.toString('base64') } },
            { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: b.toString('base64') } },
            { type: 'text', text: `You inspect a product photo for a craft beer shop. Image 1: the studio photo. Image 2: the source photo of the same product.

Score in whole numbers:
- leesbaarheid 0–100: how crisp and readable all large text and the logo are in image 1.
- druppels: % of the label surface in image 1 covered by drops.
- glans: % of the large text or logo in image 1 washed out by glare.
- echtheid 0–100: how much image 1 looks like one real, unedited studio photograph (lower for a pasted or cut-out look, a halo around the product, a light that does not match the set, or a floating base).
- etiket_gelijk: true if the label artwork in image 1 is the same as in image 2 (same words, letters, logo, colours, layout). Lighting may differ.
- verschillen: short Dutch notes on any difference or flaw only (not on what is fine), at most 4.

Always report by calling the tool "oordeel" (no other text).` },
        ] }],
    });
    const tokens = { in: r.usage.input_tokens, uit: r.usage.output_tokens };
    const blok = r.content.find((c) => c.type === 'tool_use');
    let o = (blok && blok.type === 'tool_use' ? blok.input : null) as Partial<Oordeel> | null;
    if (!o) {
        // geen tool gebruikt: JSON uit de tekst
        const t = r.content.map((c) => (c.type === 'text' ? c.text : '')).join('');
        try { o = JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1)) as Partial<Oordeel>; } catch { o = null; }
    }
    if (!o) return { oordeel: null, tokens };
    return { oordeel: {
        leesbaarheid: Number(o.leesbaarheid ?? 0), druppels: Number(o.druppels ?? 100), glans: Number(o.glans ?? 100),
        echtheid: Number(o.echtheid ?? 0), etiket_gelijk: o.etiket_gelijk === true, verschillen: Array.isArray(o.verschillen) ? o.verschillen.map(String).slice(0, 6) : [],
    }, tokens };
}

const OORDEEL_TOOL: Anthropic.Tool = {
    name: 'oordeel',
    description: 'Het oordeel over de studiofoto.',
    input_schema: {
        type: 'object',
        properties: {
            leesbaarheid: { type: 'integer', minimum: 0, maximum: 100 },
            druppels: { type: 'integer', minimum: 0, maximum: 100 },
            glans: { type: 'integer', minimum: 0, maximum: 100 },
            echtheid: { type: 'integer', minimum: 0, maximum: 100 },
            etiket_gelijk: { type: 'boolean' },
            verschillen: { type: 'array', items: { type: 'string' }, maxItems: 4 },
        },
        required: ['leesbaarheid', 'druppels', 'glans', 'echtheid', 'etiket_gelijk', 'verschillen'],
    },
};

export function foutenUitOordeel(o: Oordeel | null): string[] {
    if (!o) return ['Keurmeester gaf geen leesbaar oordeel.'];
    const f: string[] = [];
    if (!o.etiket_gelijk) f.push(`Etiket niet gelijk aan de bron${o.verschillen.length ? `: ${o.verschillen.join('; ')}` : ''}.`);
    if (o.leesbaarheid < KEUR.leesbaarheidMin) f.push(`Leesbaarheid ${o.leesbaarheid}, moet ${KEUR.leesbaarheidMin}.`);
    if (o.druppels > KEUR.druppelsOpEtiketMaxPct) f.push(`Druppels ${o.druppels}% op het etiket.`);
    if (o.glans > KEUR.glansOpTekstMaxPct) f.push(`Glans ${o.glans}% over de tekst.`);
    if (o.echtheid < KEUR.echtheidMin) f.push(`Echtheid ${o.echtheid}, moet ${KEUR.echtheidMin}.`);
    return f;
}
