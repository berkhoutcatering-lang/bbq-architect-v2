/**
 * Het product vrijstaand vinden met GrabCut (OpenCV), binnen het opgegeven kader.
 * Alleen bedoeld om licht en kleur te sturen, niet om uit te knippen: donkere
 * bodems en glimmende randen kunnen ontbreken.
 */
import { createRequire } from 'node:module';
import sharp from 'sharp';
import type { Kader } from './standen';
import { klem } from './kleur';

/** 35% van de ijkmaat: op die maat is de methode afgesteld. */
const ZOEKMAAT = 774;
const SLUITEN = 25;
export const MASKER_MIN = 0.05;
export const MASKER_MAX = 0.7;

export interface Masker { data: Uint8Array; b: number; h: number; deel: number }

type Cv = typeof import('@techstark/opencv-js');
let laden: Promise<{ cv: Cv }> | null = null;
/**
 * Pas laden als er echt een foto komt: het pakket is 13 MB. Met require, want het
 * pakket ís een belofte en daar struikelt import() in vitest over.
 */
function opencv(): Promise<{ cv: Cv }> {
    laden ??= (async () => ({ cv: await (createRequire(import.meta.url)('@techstark/opencv-js') as Promise<Cv>) }))()
        .catch((e) => { laden = null; throw e; });
    return laden;
}

/** Leeg = geen bruikbaar masker; de bewerker gaat dan verder met gelijk licht. */
export async function zoekProduct(rgb: Buffer, b: number, h: number, kader: Kader): Promise<Masker | null> {
    const s = ZOEKMAAT / Math.max(b, h);
    const mb = Math.round(b * s), mh = Math.round(h * s);
    const x0 = klem(Math.round(kader.x * mb), 1, mb - 2), y0 = klem(Math.round(kader.y * mh), 1, mh - 2);
    const kb = klem(Math.round(kader.b * mb), 0, mb - 1 - x0), kh = klem(Math.round(kader.h * mh), 0, mh - 1 - y0);
    if (kb < 8 || kh < 8) return null;
    const klein = await sharp(rgb, { raw: { width: b, height: h, channels: 3 } }).resize(mb, mh, { fit: 'fill' }).raw().toBuffer();
    /* Donker lichter maken, zodat zwart glas en zwarte achtergrond uit elkaar gaan. */
    for (let i = 0; i < klein.length; i++) klein[i] = Math.floor((klein[i] / 255) ** 0.6 * 255);

    const { cv } = await opencv();
    const weg: { delete(): void }[] = [];
    const houd = <T extends { delete(): void }>(m: T): T => { weg.push(m); return m; };
    try {
        const beeld = houd(new cv.Mat(mh, mb, cv.CV_8UC3)), m = houd(new cv.Mat());
        beeld.data.set(klein);
        cv.setRNGSeed(1);
        cv.grabCut(beeld, m, new cv.Rect(x0, y0, kb, kh), houd(new cv.Mat()), houd(new cv.Mat()), 6, cv.GC_INIT_WITH_RECT);
        for (let i = 0; i < m.data.length; i++) m.data[i] = m.data[i] & 1; // 1 = zeker product, 3 = waarschijnlijk
        const kern = houd(cv.Mat.ones(SLUITEN, SLUITEN, cv.CV_8U));
        cv.morphologyEx(m, m, cv.MORPH_CLOSE, kern);
        const vormen = houd(new cv.MatVector());
        cv.findContours(m, vormen, houd(new cv.Mat()), cv.RETR_EXTERNAL, cv.CHAIN_APPROX_NONE);
        let beste = -1, grootste = 0;
        for (let i = 0; i < vormen.size(); i++) {
            const o = cv.contourArea(houd(vormen.get(i)));
            if (o > grootste) { grootste = o; beste = i; }
        }
        if (beste < 0) return null;
        m.data.fill(0);
        cv.drawContours(m, vormen, beste, new cv.Scalar(1), -1);
        const data = Uint8Array.from(m.data);
        let vol = 0;
        for (const v of data) vol += v;
        const deel = vol / data.length;
        return deel < MASKER_MIN || deel > MASKER_MAX ? null : { data, b: mb, h: mh, deel };
    } finally {
        for (const m of weg) m.delete();
    }
}

/** Masker op fotomaat (0 tot 1), met de rand `krimp` pixels naar binnen. */
export function opMaat(m: Masker, b: number, h: number, krimp: number): Float32Array {
    const groot = new Float32Array(b * h);
    for (let y = 0; y < h; y++) {
        const fy = klem(((y + 0.5) * m.h) / h - 0.5, 0, m.h - 1), y0 = Math.floor(fy), y1 = Math.min(m.h - 1, y0 + 1), ty = fy - y0;
        for (let x = 0; x < b; x++) {
            const fx = klem(((x + 0.5) * m.b) / b - 0.5, 0, m.b - 1), x0 = Math.floor(fx), x1 = Math.min(m.b - 1, x0 + 1), tx = fx - x0;
            groot[y * b + x] = (m.data[y0 * m.b + x0] * (1 - tx) + m.data[y0 * m.b + x1] * tx) * (1 - ty) + (m.data[y1 * m.b + x0] * (1 - tx) + m.data[y1 * m.b + x1] * tx) * ty;
        }
    }
    if (krimp < 1) return groot;
    const tussen = new Float32Array(b * h), uit = new Float32Array(b * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < b; x++) {
        let v = 1;
        for (let k = Math.max(0, x - krimp), e = Math.min(b - 1, x + krimp); k <= e && v > 0; k++) v = Math.min(v, groot[y * b + k]);
        tussen[y * b + x] = v;
    }
    for (let y = 0; y < h; y++) for (let x = 0; x < b; x++) {
        let v = 1;
        for (let k = Math.max(0, y - krimp), e = Math.min(h - 1, y + krimp); k <= e && v > 0; k++) v = Math.min(v, tussen[k * b + x]);
        uit[y * b + x] = v;
    }
    return uit;
}
