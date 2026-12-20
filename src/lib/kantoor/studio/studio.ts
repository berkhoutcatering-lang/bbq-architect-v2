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

/**
 * Waar staat het product in het beeld van Gemini? Zoekt de verschuiving (dx, dy)
 * waarbij de randen (contouren) van het product het best samenvallen, op een
 * kwart van de maat, binnen ±48 px. Licht en kleur tellen zo niet mee, alleen vorm.
 * score: 1 = perfect gelijk, 0 = niets gemeen.
 */
export async function zoekProduct(op: OpPlaat, gemini: Buffer, t: StudioTemplate): Promise<{ dx: number; dy: number; score: number }> {
    const f = 4, W = Math.round(t.breedte / f), H = Math.round(t.hoogte / f);
    const randen = async (buf: Buffer) => {
        const { data } = await sharp(buf).resize(W, H, { fit: 'fill' }).removeAlpha().greyscale().blur(0.8).raw().toBuffer({ resolveWithObject: true });
        const r = new Float32Array(W * H);
        for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
            const i = y * W + x;
            r[i] = Math.abs(data[i + 1] - data[i - 1]) + Math.abs(data[i + W] - data[i - W]);
        }
        return r;
    };
    const [a, b] = await Promise.all([randen(op.png), randen(gemini)]);
    const k = op.kader, x0 = Math.floor(k.x / f), y0 = Math.floor(k.y / f), x1 = Math.ceil((k.x + k.b) / f), y1 = Math.ceil((k.y + k.h) / f);
    const corr = (dx: number, dy: number) => {
        let sab = 0, saa = 0, sbb = 0;
        for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
            const yy = y + dy, xx = x + dx;
            if (yy < 0 || yy >= H || xx < 0 || xx >= W) continue;
            const p = a[y * W + x], q = b[yy * W + xx];
            sab += p * q; saa += p * p; sbb += q * q;
        }
        return saa && sbb ? sab / Math.sqrt(saa * sbb) : 0;
    };
    let best = { dx: 0, dy: 0, score: -1 };
    for (let dy = -12; dy <= 12; dy++) for (let dx = -12; dx <= 12; dx++) {
        const c = corr(dx, dy);
        if (c > best.score) best = { dx, dy, score: c };
    }
    return { dx: best.dx * f, dy: best.dy * f, score: best.score };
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
export async function terugPlakken(gemini: Buffer, opPlaat: OpPlaat, t: StudioTemplate, schuif: { dx: number; dy: number } = { dx: 0, dy: 0 }): Promise<Buffer> {
    const { b, h } = opPlaat.kader;
    const x = Math.min(t.breedte - b, Math.max(0, opPlaat.kader.x + schuif.dx)), y = Math.min(t.hoogte - h, Math.max(0, opPlaat.kader.y + schuif.dy));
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
            const verh = Math.min(1.5, Math.max(0.3, (Gv[j] + 1) / (Ov[j] + 1)));
            const echt = Math.min(255, O[j] * verh);
            uit[i * 4 + c] = Math.round(echt);
        }
        uit[i * 4 + 3] = alfa[i];
    }
    // Alleen het licht op het product komt van Gemini. Muur, hout en schaduw blijven
    // de vaste plaat van de site: scherp, voor elk product gelijk, geen nep-reflectie.
    void G;
    const plak = await sharp(uit, { raw: { width: b, height: h, channels: 4 } }).png().toBuffer();
    const samen = await sharp(opPlaat.png).composite([{ input: plak, left: opPlaat.kader.x, top: opPlaat.kader.y }]).removeAlpha().raw().toBuffer();
    // Waar het blik op het hout staat, nemen we van Gemini alleen wat dónkerder is:
    // de echte schaduw en het contact met de plank, nooit een lichte spiegeling.
    const gv = await sharp(gemini).resize(t.breedte, t.hoogte, { fit: 'fill' }).removeAlpha().raw().toBuffer();
    const k = opPlaat.kader, cx = k.x + k.b / 2, voet = k.y + k.h;
    const zone = t.grond ?? { rx: 0.95, boven: 0.06, onder: 0.14 };
    const rx = k.b * zone.rx, boven = k.h * zone.boven, onder = k.h * zone.onder;
    for (let yy = Math.max(0, Math.floor(voet - boven)); yy < Math.min(t.hoogte, Math.ceil(voet + onder)); yy++) {
        const dy = yy < voet ? (voet - yy) / boven : (yy - voet) / onder;
        for (let xx = Math.max(0, Math.floor(cx - rx)); xx < Math.min(t.breedte, Math.ceil(cx + rx)); xx++) {
            const d = Math.hypot((xx - cx) / rx, dy);
            if (d >= 1) continue;
            const w = (1 - d * d) * (1 - alfaOp(xx, yy) / 255);
            const i = (yy * t.breedte + xx) * 3;
            for (let c = 0; c < 3; c++) {
                const donker = Math.min(samen[i + c], gv[i + c]);
                samen[i + c] = Math.round(samen[i + c] + (donker - samen[i + c]) * w);
            }
        }
    }
    function alfaOp(xx: number, yy: number) {
        const lx = xx - k.x, ly = yy - k.y;
        return lx < 0 || ly < 0 || lx >= k.b || ly >= k.h ? 0 : alfa[ly * k.b + lx];
    }
    return sharp(samen, { raw: { width: t.breedte, height: t.hoogte, channels: 3 } }).png().toBuffer();
}
