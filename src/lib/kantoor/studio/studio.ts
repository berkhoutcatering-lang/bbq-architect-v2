/**
 * Studio, de drie stappen (zie templates.ts):
 *  1. zetOpPlaat: het echte product (uitgeknipt) op de plaat, met contactschaduw;
 *  2. Gemini maakt licht, schaduw en reflectie echt (gemini.ts);
 *  3. terugPlakken: het echte etiket terug, met het licht dat Gemini gaf.
 *     Heeft Gemini het product verschoven, dan valt de stap terug op stap 1.
 */
import sharp from 'sharp';
import type { Uitsnede } from '../studiofoto';
import { plaatsing, type Maat, type StudioTemplate } from './templates';

export interface OpPlaat {
    png: Buffer;
    kader: { x: number; y: number; b: number; h: number };
    /** Het product op maat, RGBA. */
    laag: Buffer;
}

export async function zetOpPlaat(product: Uitsnede, plaat: Buffer, t: StudioTemplate, maat: Maat, blik: boolean): Promise<OpPlaat> {
    const k = plaatsing(t, maat, blik, product.breedte / product.hoogte);
    const laag = await sharp(product.data, { raw: { width: product.breedte, height: product.hoogte, channels: 4 } })
        .resize(k.b, k.h, { fit: 'fill', kernel: 'lanczos3' }).png().toBuffer();
    // contactschaduw zoals de site: ellips onder de voet, zacht, bijna zwart
    const voet = k.b;
    const schaduw = await sharp(Buffer.from(
        `<svg xmlns="http://www.w3.org/2000/svg" width="${t.breedte}" height="${t.hoogte}"><ellipse cx="${t.breedte / 2}" cy="${t.basis + 1}" rx="${voet * 0.62}" ry="8" fill="rgb(8,5,3)" fill-opacity="0.59"/></svg>`,
    )).blur(7).png().toBuffer();
    const png = await sharp(plaat).resize(t.breedte, t.hoogte, { fit: 'cover' })
        .composite([{ input: schaduw }, { input: laag, left: k.x, top: k.y }]).png().toBuffer();
    return { png, kader: k, laag };
}

async function rgb(buf: Buffer, b: number, h: number): Promise<Float32Array> {
    const { data } = await sharp(buf).resize(b, h, { fit: 'fill' }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    return Float32Array.from(data);
}

/** Gemiddeld verschil (0–255) tussen twee beelden binnen het kader, na flink vervagen: zit het product nog op zijn plek? */
export async function verschuiving(a: Buffer, b: Buffer, t: StudioTemplate, k: OpPlaat['kader']): Promise<number> {
    const vaag = (x: Buffer) => sharp(x).resize(t.breedte, t.hoogte, { fit: 'fill' }).removeAlpha()
        .extract({ left: k.x, top: k.y, width: k.b, height: k.h }).greyscale().blur(4).normalise().raw().toBuffer();
    const [p, q] = await Promise.all([vaag(a), vaag(b)]);
    let s = 0;
    for (let i = 0; i < p.length; i++) s += Math.abs(p[i] - q[i]);
    return s / p.length;
}

/**
 * Het echte product terug in het beeld van Gemini, met het licht van Gemini:
 * per pixel de verhouding van de vage versies (licht) maal het origineel (detail).
 * Letters en randen komen dus uit de echte foto, licht en kleurtoon uit Gemini.
 */
export async function terugPlakken(gemini: Buffer, opPlaat: OpPlaat, t: StudioTemplate): Promise<Buffer> {
    const { x, y, b, h } = opPlaat.kader;
    const uitsnede = (buf: Buffer) => sharp(buf).resize(t.breedte, t.hoogte, { fit: 'fill' }).removeAlpha()
        .extract({ left: x, top: y, width: b, height: h }).png().toBuffer();
    const [g, o] = await Promise.all([uitsnede(gemini), sharp(opPlaat.laag).removeAlpha().png().toBuffer()]);
    const alfa = await sharp(opPlaat.laag).extractChannel(3).raw().toBuffer();
    const sigma = Math.max(6, b / 40);
    const [G, O, Gv, Ov] = await Promise.all([
        rgb(g, b, h), rgb(o, b, h),
        rgb(await sharp(g).blur(sigma).png().toBuffer(), b, h),
        rgb(await sharp(o).blur(sigma).png().toBuffer(), b, h),
    ]);
    const uit = Buffer.alloc(b * h * 4);
    for (let i = 0; i < b * h; i++) {
        const a = alfa[i] / 255;
        for (let c = 0; c < 3; c++) {
            const j = i * 3 + c;
            const verh = Math.min(1.6, Math.max(0.4, (Gv[j] + 1) / (Ov[j] + 1)));
            const echt = Math.min(255, O[j] * verh);
            uit[i * 4 + c] = Math.round(echt * a + G[j] * (1 - a));
        }
        uit[i * 4 + 3] = 255;
    }
    const plak = await sharp(uit, { raw: { width: b, height: h, channels: 4 } }).png().toBuffer();
    return sharp(gemini).resize(t.breedte, t.hoogte, { fit: 'fill' }).composite([{ input: plak, left: x, top: y }]).png().toBuffer();
}
