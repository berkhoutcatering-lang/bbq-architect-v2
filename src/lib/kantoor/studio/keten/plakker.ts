/**
 * Plakker (software, gratis). Plakt een plat etiket op een basisblik.
 *
 * Het zware werk (Blender, uitlijnen, band volgen, licht) is per basis één keer
 * gedaan door scripts/studio/maak-basis.py; de uitkomst staat in
 * public/studio/basis/<id>/. Per bier blijft alleen over:
 *   etiket via de uv-kaart op het blik  →  × schaduw  →  + glans  →  + korrel
 *   →  met een zachte rand terug in de foto (de papierrand zit al in achter.jpg).
 * Dit is dezelfde rekensom als plak.py, nu in TypeScript zodat hij in BBQ
 * Architect draait. AI tekent hier niets: het etiket blijft pixel voor pixel de bron.
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';

export const BASIS_IDS = ['33-bedrukt', 'sleek-bedrukt', 'sleek-papier', '44-papier', '44-bedrukt', '50-bedrukt'] as const;
export type BasisId = (typeof BASIS_IDS)[number];

export interface BasisMeta {
    id: BasisId;
    blik: '33' | 'sleek' | '44' | '50';
    afwerking: 'papier' | 'bedrukt';
    hoogteMm: number;
    diameterMm: number;
    breedte: number;
    hoogte: number;
    /** Het stuk van de foto waar etiket kan zitten; schaduw, glans, alfa en uv zijn zo groot. */
    kader: { x: number; y: number; b: number; h: number };
    /** Standaardafwijking van de ruis in de basisfoto (0..1), voor de korrel op het etiket. */
    korrel: number;
}

export interface Basis {
    meta: BasisMeta;
    /** Volledige foto, RGB. */
    achter: Uint8Array;
    /** Kader, RGB. */
    schaduw: Uint8Array;
    glans: Uint8Array;
    /** Kader, één kanaal. */
    alfa: Uint8Array;
    /** Kader, u en v (0..65535) en 65535 waar etiket hoort. */
    uv: Uint16Array;
}

export const BASIS_MAP = join(process.cwd(), 'public', 'studio', 'basis');

async function rauw(buf: Buffer, kanalen: 1 | 3) {
    const beeld = sharp(buf).removeAlpha();
    const { data, info } = await (kanalen === 1 ? beeld.extractChannel(0) : beeld).raw().toBuffer({ resolveWithObject: true });
    if (info.channels !== kanalen) throw new Error(`verwacht ${kanalen} kanalen, kreeg ${info.channels}`);
    return { data: new Uint8Array(data.buffer, data.byteOffset, data.length), b: info.width, h: info.height };
}

export async function laadBasis(id: BasisId, map = BASIS_MAP): Promise<Basis> {
    const lees = (naam: string) => readFile(join(map, id, naam));
    const meta = JSON.parse((await lees('basis.json')).toString('utf8')) as BasisMeta;
    const [achter, schaduw, glans, alfa] = await Promise.all([
        lees('achter.jpg').then((b) => rauw(b, 3)),
        lees('schaduw.png').then((b) => rauw(b, 3)),
        lees('glans.png').then((b) => rauw(b, 3)),
        lees('alfa.png').then((b) => rauw(b, 1)),
    ]);
    // rgb16 is nodig: zonder dat maakt sharp er stil 8 bit van
    const uvRauw = await sharp(await lees('uv.png')).toColourspace('rgb16').raw({ depth: 'ushort' }).toBuffer({ resolveWithObject: true });
    if (uvRauw.info.channels !== 3) throw new Error('uv.png moet RGB zijn');
    const uv = new Uint16Array(uvRauw.data.buffer.slice(uvRauw.data.byteOffset, uvRauw.data.byteOffset + uvRauw.data.length));
    const { kader: k } = meta;
    if (achter.b !== meta.breedte || achter.h !== meta.hoogte) throw new Error(`basis ${id}: achter.jpg heeft de verkeerde maat`);
    for (const [naam, x] of [['schaduw', schaduw], ['glans', glans], ['alfa', alfa]] as const) {
        if (x.b !== k.b || x.h !== k.h) throw new Error(`basis ${id}: ${naam} past niet op het kader`);
    }
    if (uv.length !== k.b * k.h * 3) throw new Error(`basis ${id}: uv past niet op het kader`);
    return { meta, achter: achter.data, schaduw: schaduw.data, glans: glans.data, alfa: alfa.data, uv };
}

/** Het wit van het papier: 99,5e percentiel van het helderste kanaal, tussen 0,85 en 1 (als plak.py). */
export function papierWit(rgb: Uint8Array): number {
    const telling = new Float64Array(256);
    const n = rgb.length / 3;
    for (let i = 0; i < n; i++) {
        const j = i * 3;
        telling[Math.max(rgb[j], rgb[j + 1], rgb[j + 2])]++;
    }
    // lineair tussen twee rangen, net als numpy.percentile
    const pos = 0.995 * (n - 1);
    const laag = Math.floor(pos), frac = pos - laag;
    let som = 0, vLaag = -1, vHoog = -1;
    for (let v = 0; v < 256; v++) {
        som += telling[v];
        if (vLaag < 0 && som > laag) vLaag = v;
        if (vHoog < 0 && som > laag + 1) { vHoog = v; break; }
    }
    if (vHoog < 0) vHoog = vLaag;
    const p = vLaag + (vHoog - vLaag) * frac;
    return Math.min(1, Math.max(0.85, p / 255));
}

/** Bicubisch (a = −0,75, als OpenCV), rand doorgetrokken, coördinaat op 1/32 pixel zoals cv2.remap. */
function kubisch(t: number): [number, number, number, number] {
    const A = -0.75;
    const w0 = ((A * (t + 1) - 5 * A) * (t + 1) + 8 * A) * (t + 1) - 4 * A;
    const w1 = ((A + 2) * t - (A + 3)) * t * t + 1;
    const w2 = ((A + 2) * (1 - t) - (A + 3)) * (1 - t) * (1 - t) + 1;
    return [w0, w1, w2, 1 - w0 - w1 - w2];
}
const GEWICHTEN = Array.from({ length: 32 }, (_, i) => kubisch(i / 32));

function monster(et: Uint8Array, eb: number, eh: number, x: number, y: number, uit: Float32Array) {
    const X = Math.round(x * 32), Y = Math.round(y * 32);
    const ix = X >> 5, iy = Y >> 5;
    const wx = GEWICHTEN[X & 31], wy = GEWICHTEN[Y & 31];
    uit[0] = uit[1] = uit[2] = 0;
    for (let j = 0; j < 4; j++) {
        const yy = Math.min(eh - 1, Math.max(0, iy - 1 + j));
        let r = 0, g = 0, b = 0;
        for (let i = 0; i < 4; i++) {
            const xx = Math.min(eb - 1, Math.max(0, ix - 1 + i));
            const p = (yy * eb + xx) * 3, w = wx[i];
            r += et[p] * w; g += et[p + 1] * w; b += et[p + 2] * w;
        }
        uit[0] += r * wy[j]; uit[1] += g * wy[j]; uit[2] += b * wy[j];
    }
    // uint8 uitkomst, als cv2.remap op een 8-bit beeld
    for (let c = 0; c < 3; c++) uit[c] = Math.min(255, Math.max(0, Math.round(uit[c])));
}

/** Vaste ruis (zelfde zaad = zelfde foto). */
function ruisbron(zaad: number) {
    let s = zaad >>> 0;
    const rnd = () => {
        s = (s + 0x6d2b79f5) >>> 0;
        let t = s;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    let extra: number | null = null;
    return () => {
        if (extra !== null) { const e = extra; extra = null; return e; }
        const u = Math.max(rnd(), 1e-12), v = rnd();
        const r = Math.sqrt(-2 * Math.log(u));
        extra = r * Math.sin(2 * Math.PI * v);
        return r * Math.cos(2 * Math.PI * v);
    };
}

export interface PlakOpties {
    /** Korrel aan (standaard). Uit alleen voor de vergelijking met plak.py. */
    korrel?: boolean;
    zaad?: number;
    /** JPEG-kwaliteit (standaard 93, als plak.py). */
    kwaliteit?: number;
}

export interface Geplakt {
    jpg: Buffer;
    breedte: number;
    hoogte: number;
    /** Het wit van het etiket waarop is genormaliseerd. */
    papier: number;
}

/** Plakt een plat etiket (volle omtrek, links = achterkant links, midden = voorkant) op een basis. */
export async function plak(etiket: Buffer, basis: Basis, opties: PlakOpties = {}): Promise<Geplakt> {
    const { data: et, b: eb, h: eh } = await rauw(etiket, 3);
    const papier = papierWit(et);
    const { meta, achter, schaduw, glans, alfa, uv } = basis;
    const { breedte: W, hoogte: H, kader: k } = meta;
    const uit = new Uint8Array(achter);
    const ruis = ruisbron(opties.zaad ?? 1);
    const metKorrel = opties.korrel !== false;
    const px = new Float32Array(3);
    for (let y = 0; y < k.h; y++) {
        for (let x = 0; x < k.b; x++) {
            const i = y * k.b + x;
            const n = metKorrel ? ruis() * meta.korrel : 0;
            const a = alfa[i] / 255;
            if (a === 0 || uv[i * 3 + 2] === 0) continue;
            const u = uv[i * 3] / 65535, v = uv[i * 3 + 1] / 65535;
            monster(et, eb, eh, u * eb - 0.5, (1 - v) * eh - 0.5, px);
            const o = ((k.y + y) * W + (k.x + x)) * 3;
            for (let c = 0; c < 3; c++) {
                const geplakt = Math.min(1, px[c] / 255 / papier);
                let op = Math.min(1, geplakt * (schaduw[i * 3 + c] / 255) + glans[i * 3 + c] / 255);
                op = Math.min(1, Math.max(0, op + n));
                uit[o + c] = Math.round(255 * ((achter[o + c] / 255) * (1 - a) + op * a));
            }
        }
    }
    const jpg = await sharp(Buffer.from(uit.buffer), { raw: { width: W, height: H, channels: 3 } })
        .jpeg({ quality: opties.kwaliteit ?? 93, chromaSubsampling: '4:2:0' }).toBuffer();
    return { jpg, breedte: W, hoogte: H, papier };
}
