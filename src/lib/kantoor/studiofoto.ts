/**
 * Studiofoto: het echte blik of de echte fles uit Mathijs' foto knippen en op
 * één vaste achtergrond zetten (eiken tafel, donkere muur), met schaduw.
 *
 * Waarom zo (getest 20 dec 2026, Outer Range In The Steep): elk AI-model
 * tekent het etiket opnieuw en verzint dan kleine tekst ("ALEOHOL", "HRZY
 * INDIR PALE ALE"). Hier blijven de pixels van het etiket echt; alleen de
 * achtergrond is gemaakt (één keer, door Gemini, door Mathijs goedgekeurd).
 *
 * Eis aan de foto: product tegen een witte achtergrond (wit vel erachter en
 * eronder), recht van voren. Puur rekenwerk met sharp; geen AI, geen netwerk.
 */

import sharp from 'sharp';

export interface Uitsnede {
    /** RGBA, uitgeknipt en strak bijgesneden. */
    data: Buffer;
    breedte: number;
    hoogte: number;
}

export interface StudioOpties {
    /** Zijde van de vierkante uitvoer in pixels. */
    zijde?: number;
    /** Hoogte van het product als deel van het beeld. */
    hoogteDeel?: number;
    /** Waar de onderkant van het product staat (deel van de hoogte): op het tafelblad. */
    vloer?: number;
    /** Hoe sterk de zijkanten donkerder worden (cilinder); 0 = niet. */
    cilinder?: number;
}

const WIT = 236;

/** Bolle omtrek (monotone chain) van punten [x, y]. */
export function bolleOmtrek(p: [number, number][]): [number, number][] {
    const pts = [...p].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    if (pts.length < 3) return pts;
    const kruis = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const onder: [number, number][] = [];
    for (const q of pts) {
        while (onder.length >= 2 && kruis(onder[onder.length - 2], onder[onder.length - 1], q) <= 0) onder.pop();
        onder.push(q);
    }
    const boven: [number, number][] = [];
    for (let i = pts.length - 1; i >= 0; i--) {
        const q = pts[i];
        while (boven.length >= 2 && kruis(boven[boven.length - 2], boven[boven.length - 1], q) <= 0) boven.pop();
        boven.push(q);
    }
    return onder.slice(0, -1).concat(boven.slice(0, -1));
}

/**
 * Masker van het product: alles wat niet wit is en niet via wit met de rand
 * verbonden is; daarvan de grootste vorm, opgevuld tot zijn bolle omtrek
 * (een blik of fles is van voren altijd bol, zo vallen lichte randen niet weg).
 */
export function productMasker(rgb: Uint8Array, b: number, h: number): Uint8Array {
    const n = b * h;
    const achter = new Uint8Array(n);
    const wit = (i: number) => {
        const g = 0.299 * rgb[i * 3] + 0.587 * rgb[i * 3 + 1] + 0.114 * rgb[i * 3 + 2];
        return g > WIT;
    };
    // 1. achtergrond = wit en verbonden met de rand
    const rij: number[] = [];
    const duw = (i: number) => { if (!achter[i] && wit(i)) { achter[i] = 1; rij.push(i); } };
    for (let x = 0; x < b; x++) { duw(x); duw((h - 1) * b + x); }
    for (let y = 0; y < h; y++) { duw(y * b); duw(y * b + b - 1); }
    while (rij.length) {
        const i = rij.pop()!;
        const x = i % b, y = (i - x) / b;
        if (x > 0) duw(i - 1);
        if (x < b - 1) duw(i + 1);
        if (y > 0) duw(i - b);
        if (y < h - 1) duw(i + b);
    }
    // 2. grootste vorm van wat overblijft
    const label = new Int32Array(n);
    let beste = 0, besteGrootte = 0, volgende = 0;
    for (let s = 0; s < n; s++) {
        if (achter[s] || label[s]) continue;
        volgende++;
        let grootte = 0;
        const stapel = [s];
        label[s] = volgende;
        while (stapel.length) {
            const i = stapel.pop()!;
            grootte++;
            const x = i % b, y = (i - x) / b;
            for (const j of [x > 0 ? i - 1 : -1, x < b - 1 ? i + 1 : -1, y > 0 ? i - b : -1, y < h - 1 ? i + b : -1]) {
                if (j >= 0 && !achter[j] && !label[j]) { label[j] = volgende; stapel.push(j); }
            }
        }
        if (grootte > besteGrootte) { besteGrootte = grootte; beste = volgende; }
    }
    const masker = new Uint8Array(n);
    if (!beste) return masker;
    // 3. bolle omtrek: per rij uiterst links en rechts
    const randen: [number, number][] = [];
    for (let y = 0; y < h; y++) {
        let l = -1, r = -1;
        for (let x = 0; x < b; x++) if (label[y * b + x] === beste) { if (l < 0) l = x; r = x; }
        if (l >= 0) randen.push([l, y], [r, y]);
    }
    const omtrek = bolleOmtrek(randen);
    // 4. omtrek vullen: per rij het snijpunt met elke rand
    for (let y = 0; y < h; y++) {
        let lo = Infinity, hi = -Infinity;
        for (let k = 0; k < omtrek.length; k++) {
            const [x1, y1] = omtrek[k], [x2, y2] = omtrek[(k + 1) % omtrek.length];
            if ((y < Math.min(y1, y2)) || (y > Math.max(y1, y2))) continue;
            const xs = y1 === y2 ? [x1, x2] : [x1 + ((y - y1) * (x2 - x1)) / (y2 - y1)];
            for (const x of xs) { lo = Math.min(lo, x); hi = Math.max(hi, x); }
        }
        if (lo <= hi) for (let x = Math.ceil(lo); x <= Math.floor(hi); x++) masker[y * b + x] = 255;
    }
    return masker;
}

/** Het product uit een foto met witte achtergrond knippen. null = geen product gevonden. */
export async function knipProduct(foto: Buffer): Promise<Uitsnede | null> {
    const { data, info } = await sharp(foto).rotate().removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const { width: b, height: h } = info;
    const masker = productMasker(data, b, h);
    // randje van 1 pixel eraf en zacht maken
    // (zelf slinken: sharp's erode/raw geeft 3 kanalen en werkt hier niet zoals verwacht)
    const geslonken = new Uint8Array(b * h);
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < b - 1; x++) {
        const i = y * b + x;
        geslonken[i] = masker[i] && masker[i - 1] && masker[i + 1] && masker[i - b] && masker[i + b] ? 255 : 0;
    }
    const { data: vaag, info: vi } = await sharp(geslonken, { raw: { width: b, height: h, channels: 1 } })
        .blur(1.2).raw().toBuffer({ resolveWithObject: true });
    const zacht = (i: number) => vaag[i * vi.channels];
    let x0 = b, y0 = h, x1 = -1, y1 = -1;
    for (let y = 0; y < h; y++) for (let x = 0; x < b; x++) if (masker[y * b + x]) {
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    if (x1 < 0 || (x1 - x0) < 20 || (y1 - y0) < 40) return null;
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
    const rgba = Buffer.alloc(bw * bh * 4);
    for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
        const s = (y0 + y) * b + (x0 + x), d = (y * bw + x) * 4;
        rgba[d] = data[s * 3]; rgba[d + 1] = data[s * 3 + 1]; rgba[d + 2] = data[s * 3 + 2]; rgba[d + 3] = zacht(s);
    }
    return { data: rgba, breedte: bw, hoogte: bh };
}

/** Het uitgeknipte product op de vaste achtergrond zetten, met schaduw. Uitvoer: PNG. */
export async function zetInStudio(product: Uitsnede, achtergrond: Buffer, o: StudioOpties = {}): Promise<Buffer> {
    const S = o.zijde ?? 1400;
    const doelH = Math.round(S * (o.hoogteDeel ?? 0.75));
    const doelB = Math.round(product.breedte * (doelH / product.hoogte));
    const x0 = Math.round((S - doelB) / 2);
    const y0 = Math.round(S * (o.vloer ?? 0.86)) - doelH;
    const cil = o.cilinder ?? 0.18;

    // product op maat, met lichte cilinderschaduw op de zijkanten (letters blijven gelijk)
    const { data: p, info } = await sharp(product.data, { raw: { width: product.breedte, height: product.hoogte, channels: 4 } })
        .resize(doelB, doelH, { kernel: 'lanczos3' }).raw().toBuffer({ resolveWithObject: true });
    for (let x = 0; x < info.width; x++) {
        const u = (x / (info.width - 1)) * 2 - 1 + 0.2;
        const f = 1 - cil * (1 - Math.cos(Math.max(-1.2, Math.min(1.2, u)) * 1.15));
        for (let y = 0; y < info.height; y++) {
            const i = (y * info.width + x) * 4;
            p[i] = Math.min(255, p[i] * f); p[i + 1] = Math.min(255, p[i + 1] * f); p[i + 2] = Math.min(255, p[i + 2] * f);
        }
    }
    const productPng = await sharp(p, { raw: { width: info.width, height: info.height, channels: 4 } }).png().toBuffer();

    // zachte schaduw onder het product
    const rx = Math.round(doelB * 0.62), ry = Math.max(4, Math.round(S * 0.022));
    const schaduw = Buffer.from(
        `<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}"><ellipse cx="${S / 2}" cy="${y0 + doelH - 4}" rx="${rx}" ry="${ry}" fill="black" fill-opacity="0.75"/></svg>`,
    );
    const schaduwPng = await sharp(schaduw).blur(14).png().toBuffer();

    return sharp(achtergrond)
        .resize(S, S, { fit: 'cover' })
        .composite([{ input: schaduwPng, left: 0, top: 0 }, { input: productPng, left: x0, top: y0 }])
        .png()
        .toBuffer();
}
