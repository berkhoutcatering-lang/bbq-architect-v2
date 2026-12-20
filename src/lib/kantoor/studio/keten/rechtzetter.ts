/**
 * Rechtzetter (software, gratis). Van het beeld van de Belichter naar de
 * vaste studiofoto:
 *  1. zoekt waar Gemini het product neerzette (vorm, geen kleur), ook als hij
 *     het groter of kleiner maakte (Hero: ~8%);
 *  2. neemt van Gemini alleen het licht (zacht, als verhouding) en de schaduw
 *     rond de voet (alleen wat donkerder is);
 *  3. zet het echte product op exact de maat en plek van de opzet, in de
 *     vaste set. Tafelblad, maat en plek liggen zo vast; het etiket blijft echt.
 */
import sharp from 'sharp';
import { tafelLijnen } from '../fotograaf';
import { BEELD, contactSchaduw, type Kader, type Opzet } from './opzetter';

export interface Uitlijning { sx: number; sy: number; dx: number; dy: number; gelijk: number }

async function randen(buf: Buffer, W: number, H: number): Promise<Float32Array> {
    const { data } = await sharp(buf).resize(W, H, { fit: 'fill' }).removeAlpha().greyscale().blur(0.8).raw().toBuffer({ resolveWithObject: true });
    const r = new Float32Array(W * H);
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
        const i = y * W + x;
        r[i] = Math.abs(data[i + 1] - data[i - 1]) + Math.abs(data[i + W] - data[i - W]);
    }
    return r;
}

/**
 * Waar staat het product in het beeld van Gemini, ten opzichte van de opzet?
 * Beide beelden hebben de maat van de uitsnede. Een punt p in de opzet hoort
 * bij q = A + (p − A)·s + d in Gemini, met A het midden van de voet.
 * Grof op 1/8, daarna fijn op 1/4 met aparte schaal in x en y.
 */
export async function lijnUit(opzet: Buffer, gemini: Buffer, k: Kader, maat: { b: number; h: number }): Promise<Uitlijning> {
    const corr = (a: Float32Array, b: Float32Array, W: number, H: number, f: number, sx: number, sy: number, dx: number, dy: number, stap: number) => {
        const x0 = Math.max(0, Math.floor(k.x / f) - 3), x1 = Math.min(W, Math.ceil((k.x + k.b) / f) + 3);
        const y0 = Math.max(0, Math.floor(k.y / f) - 3), y1 = Math.min(H, Math.ceil((k.y + k.h) / f) + 2);
        const ax = (k.x + k.b / 2) / f, ay = (k.y + k.h) / f;
        let sab = 0, saa = 0, sbb = 0;
        for (let y = y0; y < y1; y += stap) {
            const yy = Math.round(ay + (y - ay) * sy + dy);
            if (yy < 0 || yy >= H) continue;
            for (let x = x0; x < x1; x += stap) {
                const xx = Math.round(ax + (x - ax) * sx + dx);
                if (xx < 0 || xx >= W) continue;
                const p = a[y * W + x], q = b[yy * W + xx];
                sab += p * q; saa += p * p; sbb += q * q;
            }
        }
        return saa && sbb ? sab / Math.sqrt(saa * sbb) : 0;
    };
    // grof
    let f = 8, W = Math.round(maat.b / f), H = Math.round(maat.h / f);
    let [a, b] = await Promise.all([randen(opzet, W, H), randen(gemini, W, H)]);
    const bereik = Math.round((0.12 * maat.h) / f);
    let best = { s: 1, dx: 0, dy: 0, c: -1 };
    for (let s = 0.84; s <= 1.161; s += 0.02) for (let dy = -bereik; dy <= bereik; dy += 2) for (let dx = -bereik; dx <= bereik; dx += 2) {
        const c = corr(a, b, W, H, f, s, s, dx, dy, 1);
        if (c > best.c) best = { s, dx, dy, c };
    }
    // fijn
    f = 4; W = Math.round(maat.b / f); H = Math.round(maat.h / f);
    [a, b] = await Promise.all([randen(opzet, W, H), randen(gemini, W, H)]);
    let fijn: Uitlijning = { sx: best.s, sy: best.s, dx: best.dx * 2, dy: best.dy * 2, gelijk: -1 };
    const start = { ...fijn };
    for (let sx = start.sx - 0.03; sx <= start.sx + 0.031; sx += 0.01) for (let sy = start.sy - 0.03; sy <= start.sy + 0.031; sy += 0.01)
        for (let dy = start.dy - 4; dy <= start.dy + 4; dy++) for (let dx = start.dx - 4; dx <= start.dx + 4; dx++) {
            const c = corr(a, b, W, H, f, sx, sy, dx, dy, 2);
            if (c > fijn.gelijk) fijn = { sx, sy, dx, dy, gelijk: c };
        }
    return { sx: +fijn.sx.toFixed(3), sy: +fijn.sy.toFixed(3), dx: fijn.dx * f, dy: fijn.dy * f, gelijk: +fijn.gelijk.toFixed(3) };
}

/** Het beeld van Gemini teruggezet op de opzet: pixel p krijgt Gemini(A + (p − A)·s + d). RGB, maat van de uitsnede. */
export async function zetGeminiTerug(gemini: Buffer, k: Kader, maat: { b: number; h: number }, u: Uitlijning): Promise<Buffer> {
    const { b: W, h: H } = maat;
    const { data: g } = await sharp(gemini).resize(W, H, { fit: 'fill' }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const uit = Buffer.alloc(W * H * 3);
    const ax = k.x + k.b / 2, ay = k.y + k.h;
    for (let y = 0; y < H; y++) {
        const fy = Math.min(H - 1.001, Math.max(0, ay + (y - ay) * u.sy + u.dy));
        const y0 = Math.floor(fy), ty = fy - y0;
        for (let x = 0; x < W; x++) {
            const fx = Math.min(W - 1.001, Math.max(0, ax + (x - ax) * u.sx + u.dx));
            const x0 = Math.floor(fx), tx = fx - x0;
            const i00 = (y0 * W + x0) * 3, i10 = i00 + 3, i01 = i00 + W * 3, i11 = i01 + 3, d = (y * W + x) * 3;
            for (let c = 0; c < 3; c++) {
                uit[d + c] = Math.round((g[i00 + c] * (1 - tx) + g[i10 + c] * tx) * (1 - ty) + (g[i01 + c] * (1 - tx) + g[i11 + c] * tx) * ty);
            }
        }
    }
    return sharp(uit, { raw: { width: W, height: H, channels: 3 } }).png().toBuffer();
}

/** Grenzen voor het licht dat we van Gemini overnemen (verhouding per kanaal). */
export const LICHT_MIN = 0.35;
export const LICHT_MAX = 1.4;

export interface Rechtgezet {
    jpg: Buffer;
    uitlijning: Uitlijning;
    /** Tafelranden van set en foto (deel van de hoogte). */
    tafel: { set: { achter: number; voor: number }; foto: { achter: number; voor: number } };
    /** Het product zoals het in de foto staat (RGBA), voor de Keurmeester. */
    product: Buffer;
}

export async function zetRecht(op: Opzet, belicht: Buffer): Promise<Rechtgezet> {
    const { breedte: W, hoogte: H } = BEELD;
    const U = op.uitsnede;
    const kIn: Kader = { x: op.kader.x - U.x, y: op.kader.y - U.y, b: op.kader.b, h: op.kader.h };
    const opzetUit = await sharp(op.opzet).extract({ left: U.x, top: U.y, width: U.b, height: U.h }).png().toBuffer();
    const u = await lijnUit(opzetUit, belicht, kIn, U);
    const gTerug = await zetGeminiTerug(belicht, kIn, U, u);

    // 1. Licht op het product: zachte verhouding Gemini / opzet, toegepast op de echte pixels.
    const { b, h } = op.kader;
    const sigma = Math.max(6, b / 40);
    const knip = (buf: Buffer) => sharp(buf).extract({ left: kIn.x, top: kIn.y, width: b, height: h });
    const rgb = async (s: sharp.Sharp) => Float32Array.from((await s.removeAlpha().raw().toBuffer()));
    const [Gv, Ov] = await Promise.all([rgb(knip(gTerug).blur(sigma)), rgb(knip(opzetUit).blur(sigma))]);
    const { data: echt } = await sharp(op.laag).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const product = Buffer.alloc(b * h * 4);
    for (let i = 0; i < b * h; i++) {
        for (let c = 0; c < 3; c++) {
            const j = i * 3 + c;
            const verh = Math.min(LICHT_MAX, Math.max(LICHT_MIN, (Gv[j] + 1) / (Ov[j] + 1)));
            product[i * 4 + c] = Math.min(255, Math.round(echt[i * 4 + c] * verh));
        }
        product[i * 4 + 3] = echt[i * 4 + 3];
    }
    const productPng = await sharp(product, { raw: { width: b, height: h, channels: 4 } }).png().toBuffer();

    // 2. Vaste set + schaduw van de code.
    const basis = await sharp(op.set).composite([{ input: await contactSchaduw(op.kader) }]).removeAlpha().raw().toBuffer();

    // 3. Rond de voet: van Gemini alleen wat donkerder is (echte schaduw, contact met het blad).
    const { data: g } = await sharp(gTerug).raw().toBuffer({ resolveWithObject: true });
    const cx = op.kader.x + b / 2, voet = op.kader.y + h;
    const rx = b * 0.95, boven = h * 0.06, onder = h * 0.14;
    const alfaOp = (x: number, y: number) => {
        const lx = x - op.kader.x, ly = y - op.kader.y;
        return lx < 0 || ly < 0 || lx >= b || ly >= h ? 0 : echt[(ly * b + lx) * 4 + 3];
    };
    for (let y = Math.max(0, Math.floor(voet - boven)); y < Math.min(H, Math.ceil(voet + onder)); y++) {
        const dy = y < voet ? (voet - y) / boven : (y - voet) / onder;
        for (let x = Math.max(0, Math.floor(cx - rx)); x < Math.min(W, Math.ceil(cx + rx)); x++) {
            const d = Math.hypot((x - cx) / rx, dy);
            if (d >= 1) continue;
            const gx = x - U.x, gy = y - U.y;
            if (gx < 0 || gy < 0 || gx >= U.b || gy >= U.h) continue;
            const w = (1 - d * d) * (1 - alfaOp(x, y) / 255);
            const i = (y * W + x) * 3, j = (gy * U.b + gx) * 3;
            for (let c = 0; c < 3; c++) basis[i + c] = Math.round(basis[i + c] - w * Math.max(0, basis[i + c] - g[j + c]));
        }
    }
    const jpg = await sharp(basis, { raw: { width: W, height: H, channels: 3 } })
        .composite([{ input: productPng, left: op.kader.x, top: op.kader.y }])
        .jpeg({ quality: 92, mozjpeg: true }).toBuffer();
    const [lijnSet, lijnFoto] = await Promise.all([tafelLijnen(op.set), tafelLijnen(jpg)]);
    return { jpg, uitlijning: u, tafel: { set: lijnSet, foto: lijnFoto }, product: productPng };
}
