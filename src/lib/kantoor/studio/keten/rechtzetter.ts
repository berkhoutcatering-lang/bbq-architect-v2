/**
 * Rechtzetter (software, gratis). Van het beeld van de Belichter naar de
 * vaste studiofoto:
 *  1. zoekt waar Gemini het product neerzette (vorm, geen kleur), ook als hij
 *     het groter of kleiner maakte (Hero: ~8%);
 *  2. neemt van Gemini alleen het licht (zacht, als verhouding) en de schaduw
 *     rond de voet (alleen wat donkerder is);
 *  3. zet het echte product op exact de maat en plek van de opzet, in de
 *     vaste set. Tafelblad, maat en plek liggen zo vast; het etiket blijft echt.
 *
 * Liet het fotomodel het product precies staan (Nano Banana 3), dan gaat het
 * natuurlijker: zijn foto is de basis (rand, metaal, schaduw, tafel) en alleen
 * de bedrukking komt uit de bronfoto. Zie staatGoed en zetRechtNatuurlijk.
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

/** Tafelrand mag zoveel van de set afwijken (deel van de hoogte). */
export const TAFEL_MAX = 0.004;

/** Grenzen voor het licht dat we van Gemini overnemen (verhouding per kanaal). */
export const LICHT_MIN = 0.35;
export const LICHT_MAX = 1.4;

/** Drie keer een lopend gemiddelde = bijna een Gauss-vervaging, apart in x en y (O(n)). */
export function vervaag(v: Float32Array, b: number, h: number, rx: number, ry: number): Float32Array {
    let a: Float32Array = v, t: Float32Array = new Float32Array(b * h);
    const pas = (bron: Float32Array, doel: Float32Array, r: number, horizontaal: boolean) => {
        const n = horizontaal ? b : h, m = horizontaal ? h : b;
        for (let k = 0; k < m; k++) {
            const at = (j: number) => (horizontaal ? k * b + Math.min(n - 1, Math.max(0, j)) : Math.min(n - 1, Math.max(0, j)) * b + k);
            let som = 0;
            for (let j = -r; j <= r; j++) som += bron[at(j)];
            for (let j = 0; j < n; j++) {
                doel[horizontaal ? k * b + j : j * b + k] = som / (2 * r + 1);
                som += bron[at(j + r + 1)] - bron[at(j - r)];
            }
        }
    };
    for (let i = 0; i < 3; i++) {
        if (rx > 0) { pas(a, t, rx, true); [a, t] = [t, a]; }
        if (ry > 0) { pas(a, t, ry, false); [a, t] = [t, a]; }
    }
    return a;
}

/**
 * De lichtkaart: per pixel helderheid Gemini / helderheid echt, alleen waar het
 * etiket vlak is (geen randen van letters) en niet te donker; daarna glad
 * gemaakt met gewichten (smal in x, lang in y: lichtbanen op een cilinder).
 * Kleur: één tint voor het hele product, hooguit ±8% per kanaal.
 */
export function lichtkaart(echt: Uint8Array | Buffer, gemini: Uint8Array | Buffer, b: number, h: number): { gain: Float32Array; tint: [number, number, number] } {
    const n = b * h;
    const lum = (d: Uint8Array | Buffer, i: number, k: number) => 0.299 * d[i * k] + 0.587 * d[i * k + 1] + 0.114 * d[i * k + 2];
    const E = new Float32Array(n), G = new Float32Array(n);
    for (let i = 0; i < n; i++) { E[i] = lum(echt, i, 4); G[i] = lum(gemini, i, 3); }
    const w = new Float32Array(n), wr = new Float32Array(n);
    const som = [0, 0, 0], somE = [0, 0, 0];
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < b - 1; x++) {
        const i = y * b + x;
        if (echt[i * 4 + 3] < 220 || E[i] < 35 || G[i] < 8) continue;
        const rand = Math.abs(E[i + 1] - E[i - 1]) + Math.abs(E[i + b] - E[i - b]);
        if (rand > 18) continue; // letterrand: telt niet mee
        const r = Math.min(2.2, Math.max(0.25, G[i] / E[i]));
        w[i] = 1; wr[i] = r;
        for (let c = 0; c < 3; c++) { som[c] += gemini[i * 3 + c]; somE[c] += echt[i * 4 + c]; }
    }
    const rx = Math.max(3, Math.round(b / 45)), ry = Math.max(10, Math.round(h / 14));
    const [teller, noemer] = [vervaag(wr, b, h, rx, ry), vervaag(w, b, h, rx, ry)];
    const gain = new Float32Array(n);
    for (let i = 0; i < n; i++) gain[i] = noemer[i] > 0.02 ? Math.min(LICHT_MAX, Math.max(LICHT_MIN, teller[i] / noemer[i])) : 1;
    const totaal = (som[0] + som[1] + som[2]) / Math.max(1, somE[0] + somE[1] + somE[2]);
    const tint = [0, 1, 2].map((c) => (somE[c] ? Math.min(1.08, Math.max(0.92, som[c] / somE[c] / (totaal || 1))) : 1)) as [number, number, number];
    return { gain, tint };
}

/**
 * Per rij: 1 = blank metaal (hals en deksel boven, onderrand onder), 0 = het
 * bedrukte lijf. Het lijf is waar het blik zijn volle breedte heeft; de grens
 * ligt een half procent het metaal in en loopt over ±1% zacht in.
 */
export function metaalRijen(rgba: Uint8Array | Buffer, b: number, h: number, drempel = 0.975): Float32Array {
    const breed = new Float32Array(h);
    for (let y = 0; y < h; y++) {
        let l = -1, r = -1;
        for (let x = 0; x < b; x++) if (rgba[(y * b + x) * 4 + 3] > 128) { if (l < 0) l = x; r = x; }
        breed[y] = l < 0 ? 0 : r - l + 1;
    }
    let max = 0;
    for (const v of breed) max = Math.max(max, v);
    let boven = 0, onder = h - 1;
    while (boven < h * 0.35 && breed[boven] < drempel * max) boven++;
    while (onder > h * 0.65 && breed[onder] < drempel * max) onder--;
    const marge = Math.round(h * 0.005), zacht = Math.max(2, Math.round(h * 0.01));
    const grensB = boven - marge, grensO = onder + marge;
    const w = new Float32Array(h);
    for (let y = 0; y < h; y++) {
        if (y < grensB) w[y] = Math.min(1, (grensB - y) / zacht);
        else if (y > grensO) w[y] = Math.min(1, (y - grensO) / zacht);
    }
    return w;
}

export interface Rechtgezet {
    jpg: Buffer;
    /** natuurlijk = foto van het model als basis; geplakt = product in de vaste set. */
    manier: 'natuurlijk' | 'geplakt';
    uitlijning: Uitlijning;
    /** Tafelranden van set en foto (deel van de hoogte). */
    tafel: { set: { achter: number; voor: number }; foto: { achter: number; voor: number } };
    /** Het product zoals het in de foto staat (RGBA), voor de Keurmeester. */
    product: Buffer;
    /** Per pixel hoeveel uit de bronfoto komt (alleen bij natuurlijk). */
    uitBron?: Float32Array;
}

/** Zoveel mag het model schuiven, schalen of vervormen voordat zijn foto niet meer als basis dient. */
export const GOED = { schaal: 0.015, schuif: 0.006, gelijk: 0.8 } as const;

/** Staat het product in de foto van het model op dezelfde plek en maat als in de opzet? */
export function staatGoed(u: Uitlijning, productHoogte: number): boolean {
    return Math.abs(u.sx - 1) <= GOED.schaal && Math.abs(u.sy - 1) <= GOED.schaal
        && Math.hypot(u.dx, u.dy) <= GOED.schuif * productHoogte && u.gelijk >= GOED.gelijk;
}

/**
 * Hoeveel van elke pixel uit de bronfoto komt (0–1). Op de bedrukking 1; bij de
 * zijranden, de boven- en onderrand en op blank metaal loopt het zacht naar de
 * foto van het model, zodat er geen uitgeknipte rand te zien is.
 */
export function bedrukking(rgba: Uint8Array | Buffer, metaal: Float32Array, b: number, h: number): Float32Array {
    const m = new Float32Array(b * h);
    const inX = b * 0.008, zachtX = b * 0.035, zachtY = h * 0.012;
    const vloeiend = (t: number) => { const c = Math.min(1, Math.max(0, t)); return c * c * (3 - 2 * c); };
    const vol = (y: number) => { let l = -1, r = -1; for (let x = 0; x < b; x++) if (rgba[(y * b + x) * 4 + 3] > 128) { if (l < 0) l = x; r = x; } return [l, r]; };
    let boven = 0, onder = h - 1;
    while (boven < h && vol(boven)[0] < 0) boven++;
    while (onder > 0 && vol(onder)[0] < 0) onder--;
    for (let y = boven; y <= onder; y++) {
        const [l, r] = vol(y);
        if (l < 0) continue;
        const v = (1 - metaal[y]) * vloeiend((y - boven) / zachtY) * vloeiend((onder - y) / zachtY);
        if (v <= 0) continue;
        for (let x = l; x <= r; x++) m[y * b + x] = v * vloeiend((Math.min(x - l, r - x) - inX) / zachtX) * (rgba[(y * b + x) * 4 + 3] / 255);
    }
    return m;
}

/** Kleurverschuiving per rij (som over rood, groen en blauw van het aandeel in de pixel). */
export function kleurVerschil(echt: Uint8Array | Buffer, foto: Uint8Array | Buffer, b: number, h: number): Float32Array {
    const verschil = new Float32Array(h);
    for (let y = 0; y < h; y++) {
        let l = -1, r = -1, som = 0, n = 0;
        for (let x = 0; x < b; x++) if (echt[(y * b + x) * 4 + 3] > 200) { if (l < 0) l = x; r = x; }
        const rand = (r - l) * 0.15;
        for (let x = Math.ceil(l + rand); l >= 0 && x <= r - rand; x += 2) {
            const i = (y * b + x) * 4, j = (y * b + x) * 3;
            const se = echt[i] + echt[i + 1] + echt[i + 2] + 30, sf = foto[j] + foto[j + 1] + foto[j + 2] + 30;
            for (let c = 0; c < 3; c++) som += Math.abs(echt[i + c] / se - foto[j + c] / sf);
            n++;
        }
        verschil[y] = n ? som / n : 1;
    }
    return verschil;
}

/**
 * Welke rijen van een fles zijn etiket (1) en welke glas (0)? Glas krijgt in het
 * licht van de set een andere kleur (doorlicht geel wordt donkerbruin), drukwerk
 * niet. Waar de kleur gelijk blijft, komt het beeld uit de bronfoto.
 */
export function etiketRijen(echt: Uint8Array | Buffer, foto: Uint8Array | Buffer, b: number, h: number): Float32Array {
    const glad = vervaag(kleurVerschil(echt, foto, b, h), 1, h, 0, Math.max(2, Math.round(h * 0.004)));
    const ruw = new Float32Array(h);
    for (let y = 0; y < h; y++) ruw[y] = glad[y] < GLAS_VERSCHIL ? 1 : 0;
    // losse smalle stroken zijn geen etiket
    for (let y = 0; y < h;) { let e = y; while (e < h && ruw[e] === ruw[y]) e++; if (ruw[y] && e - y < h * 0.04) ruw.fill(0, y, e); y = e; }
    return ruw;
}
/** Kleurverschuiving waarboven een rij glas is (La Corne Triple: etiket tot 0,06, glas vanaf 0,10). */
const GLAS_VERSCHIL = 0.08;
/** Minder etiket dan dit deel van de fles gevonden: niet te vertrouwen, dan de vaste set. */
const ETIKET_MIN = 0.25;

/** Geeft null als op een fles niet duidelijk is waar het etiket zit. */
async function zetRechtNatuurlijk(op: Opzet, gTerug: Buffer, u: Uitlijning): Promise<Rechtgezet | null> {
    const { breedte: W, hoogte: H } = BEELD;
    const U = op.uitsnede, { b, h } = op.kader;
    // 1. De foto van het model in de vaste set. De naad om de uitsnede loopt zacht over;
    //    waar de uitsnede tot de beeldrand komt, is er geen naad.
    const basis = await sharp(op.set).removeAlpha().raw().toBuffer();
    const { data: g } = await sharp(gTerug).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const naad = Math.max(1, Math.round(U.b * 0.09));
    for (let y = 0; y < U.h; y++) for (let x = 0; x < U.b; x++) {
        const d = Math.min(U.x > 0 ? x : naad, U.x + U.b < W ? U.b - 1 - x : naad, U.y > 0 ? y : naad, U.y + U.h < H ? U.h - 1 - y : naad) / naad;
        const c = Math.min(1, d), w = c * c * (3 - 2 * c);
        const i = ((y + U.y) * W + x + U.x) * 3, j = (y * U.b + x) * 3;
        for (let k = 0; k < 3; k++) basis[i + k] = Math.round(basis[i + k] * (1 - w) + g[j + k] * w);
    }
    // 2. De bedrukking uit de bronfoto, in het licht van het model.
    const { data: echt } = await sharp(op.laag).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const gK = Buffer.alloc(b * h * 3);
    for (let y = 0; y < h; y++) g.copy(gK, y * b * 3, ((y + op.kader.y - U.y) * U.b + op.kader.x - U.x) * 3, ((y + op.kader.y - U.y) * U.b + op.kader.x - U.x + b) * 3);
    // Van de foto: blank metaal (blik) of glas en kroonkurk (fles). De rest is drukwerk.
    let kaal: Float32Array;
    if (op.verpakking === 'blik') kaal = metaalRijen(echt, b, h);
    else {
        const etiket = etiketRijen(echt, gK, b, h);
        if (etiket.reduce((s, v) => s + v, 0) < h * ETIKET_MIN) return null;
        kaal = vervaag(etiket.map((v) => 1 - v), 1, h, 0, Math.max(1, Math.round(h * 0.002)));
    }
    // Het licht alleen meten waar drukwerk zit: glas verandert van kleur en zou het etiket meekleuren.
    const drukwerk = Buffer.from(echt);
    for (let i = 0; i < b * h; i++) if (kaal[(i / b) | 0] > 0.5) drukwerk[i * 4 + 3] = 0;
    const licht = lichtkaart(op.verpakking === 'fles' ? drukwerk : echt, gK, b, h);
    const deel = bedrukking(echt, kaal, b, h);
    const product = Buffer.alloc(b * h * 4);
    for (let i = 0; i < b * h; i++) {
        const j = ((((i / b) | 0) + op.kader.y) * W + (i % b) + op.kader.x) * 3;
        for (let c = 0; c < 3; c++) {
            const eigen = Math.min(255, echt[i * 4 + c] * licht.gain[i] * licht.tint[c]);
            basis[j + c] = Math.round(basis[j + c] * (1 - deel[i]) + eigen * deel[i]);
            product[i * 4 + c] = basis[j + c];
        }
        product[i * 4 + 3] = echt[i * 4 + 3];
    }
    const jpg = await sharp(basis, { raw: { width: W, height: H, channels: 3 } }).jpeg({ quality: 92, mozjpeg: true }).toBuffer();
    const [lijnSet, lijnFoto, productPng] = await Promise.all([tafelLijnen(op.set), tafelLijnen(jpg), sharp(product, { raw: { width: b, height: h, channels: 4 } }).png().toBuffer()]);
    return { jpg, uitBron: deel, manier: 'natuurlijk', uitlijning: u, tafel: { set: lijnSet, foto: lijnFoto }, product: productPng };
}

export async function zetRecht(op: Opzet, belicht: Buffer): Promise<Rechtgezet> {
    const { breedte: W, hoogte: H } = BEELD;
    const U = op.uitsnede;
    const kIn: Kader = { x: op.kader.x - U.x, y: op.kader.y - U.y, b: op.kader.b, h: op.kader.h };
    const opzetUit = await sharp(op.opzet).extract({ left: U.x, top: U.y, width: U.b, height: U.h }).png().toBuffer();
    const u = await lijnUit(opzetUit, belicht, kIn, U);
    if (staatGoed(u, op.kader.h)) {
        // Niet schalen of schuiven: de foto van het model blijft zo scherp en recht als hij is.
        const heel = await sharp(belicht).resize(U.b, U.h, { fit: 'fill' }).removeAlpha().png().toBuffer();
        const n = await zetRechtNatuurlijk(op, heel, u);
        // Schoof het model het tafelblad, dan houden we de vaste set aan.
        if (n && Math.max(Math.abs(n.tafel.foto.achter - n.tafel.set.achter), Math.abs(n.tafel.foto.voor - n.tafel.set.voor)) <= TAFEL_MAX) return n;
    }
    const gTerug = await zetGeminiTerug(belicht, kIn, U, u);

    // 1. Licht op het product: één kleurloze lichtkaart (helderheid Gemini / helderheid echt),
    //    glad in banen zoals op een blik, zonder randjes van Gemini's letters. Plus één
    //    kleine, overal gelijke kleurtemperatuur. Het etiket zelf blijft de echte foto.
    const { b, h } = op.kader;
    const { data: echt } = await sharp(op.laag).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const { data: gK } = await sharp(gTerug).extract({ left: kIn.x, top: kIn.y, width: b, height: h }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const licht = lichtkaart(echt, gK, b, h);
    // Blik: hals, deksel en onderrand zijn blank aluminium, geen etiket. Die neemt Gemini
    // (echt metaal in plaats van de render van de leverancier); het bedrukte lijf blijft echt.
    const metaal = op.verpakking === 'blik' ? metaalRijen(echt, b, h) : new Float32Array(h);
    const product = Buffer.alloc(b * h * 4);
    for (let i = 0; i < b * h; i++) {
        const g = licht.gain[i], w = metaal[(i / b) | 0];
        for (let c = 0; c < 3; c++) {
            const eigen = Math.min(255, echt[i * 4 + c] * g * licht.tint[c]);
            product[i * 4 + c] = Math.round(w * gK[i * 3 + c] + (1 - w) * eigen);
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
    return { jpg, manier: 'geplakt', uitlijning: u, tafel: { set: lijnSet, foto: lijnFoto }, product: productPng };
}
