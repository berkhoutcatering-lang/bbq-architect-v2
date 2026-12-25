/**
 * Knipper (deel van de Opzetter, software). Haalt het product uit een
 * bronfoto met een effen achtergrond, ook als het product zelf bijna wit is
 * (Basqueland Hero: wit etiket op een wit vel; de oude knipper vond daar alleen
 * de rode cirkel).
 *
 * Achtergrond = de kleur van de rand, met een kleine marge, verbonden met de
 * rand. Het product = de bolle omtrek van alles wat overblijft (kleine
 * stipjes niet meegeteld). Een blik is van voren altijd bol. Een fles niet: die
 * loopt bij de hals naar binnen, dus daar volgt de knip per rij de echte rand.
 */
import sharp from 'sharp';
import { bolleOmtrek, type Uitsnede } from '../../studiofoto';

export interface KnipUitslag extends Uitsnede { achtergrond: [number, number, number] }

export function randKleur(rgb: Uint8Array, b: number, h: number): [number, number, number] {
    const k: number[][] = [[], [], []];
    const neem = (i: number) => { for (let c = 0; c < 3; c++) k[c].push(rgb[i * 3 + c]); };
    for (let x = 0; x < b; x += 2) { neem(x); neem((h - 1) * b + x); }
    for (let y = 0; y < h; y += 2) { neem(y * b); neem(y * b + b - 1); }
    return k.map((v) => v.sort((a, z) => a - z)[v.length >> 1]) as [number, number, number];
}

/**
 * Omtrek van een fles, per rij. Een fles is links en rechts gelijk: mist aan één
 * kant een stuk (wit etiket op wit vel), dan telt de andere kant. Kleine gaten
 * in de hoogte worden gedicht met de rijen eromheen.
 */
export function flesOmtrek(rijen: Map<number, [number, number]>, h: number): Map<number, [number, number]> {
    const middens = [...rijen.values()].map(([l, r]) => (l + r) / 2).sort((a, z) => a - z);
    const as = middens[middens.length >> 1] ?? 0;
    const half = new Float32Array(h).fill(-1);
    for (const [y, [l, r]] of rijen) half[y] = Math.max(as - l, r - as);
    const k = Math.max(1, Math.round(rijen.size * 0.006));
    const over = (v: Float32Array, beste: (a: number, z: number) => number) => {
        const u = new Float32Array(h).fill(-1);
        for (const y of rijen.keys()) { let w = v[y]; for (let j = Math.max(0, y - k); j <= Math.min(h - 1, y + k); j++) if (v[j] >= 0) w = beste(w, v[j]); u[y] = w; }
        return u;
    };
    const dicht = over(over(half, Math.max), Math.min);
    return new Map([...rijen.keys()].map((y) => [y, [as - dicht[y], as + dicht[y]]]));
}

export function maskerVanBron(rgb: Uint8Array, b: number, h: number, marge?: number, verpakking: 'blik' | 'fles' = 'blik'): Uint8Array {
    const n = b * h;
    const bg = randKleur(rgb, b, h);
    // pure wit (renders) mag strak; een lichtgrijs vel krijgt meer marge
    const m = marge ?? (Math.min(...bg) >= 250 ? 3 : 10);
    const isBg = (i: number) => Math.abs(rgb[i * 3] - bg[0]) <= m && Math.abs(rgb[i * 3 + 1] - bg[1]) <= m && Math.abs(rgb[i * 3 + 2] - bg[2]) <= m;
    // Zachte schaduw op het vel (packshots hebben die vaak): grijs zonder kleur dat in
    // kleine stapjes donkerder wordt, hoort bij de achtergrond. Een harde rand (het blik) niet.
    const lum = (i: number) => 0.299 * rgb[i * 3] + 0.587 * rgb[i * 3 + 1] + 0.114 * rgb[i * 3 + 2];
    const grijs = (i: number) => Math.max(rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2]) - Math.min(rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2]) <= 12;
    const bgLum = 0.299 * bg[0] + 0.587 * bg[1] + 0.114 * bg[2];
    const schaduw = (van: number, naar: number) => grijs(naar) && lum(naar) >= bgLum - 70 && Math.abs(lum(naar) - lum(van)) <= 2.5;
    const achter = new Uint8Array(n);
    const rij: number[] = [];
    const duw = (i: number, van = -1) => { if (!achter[i] && (isBg(i) || (van >= 0 && schaduw(van, i)))) { achter[i] = 1; rij.push(i); } };
    for (let x = 0; x < b; x++) { duw(x); duw((h - 1) * b + x); }
    for (let y = 0; y < h; y++) { duw(y * b); duw(y * b + b - 1); }
    while (rij.length) {
        const i = rij.pop()!;
        const x = i % b, y = (i - x) / b;
        if (x > 0) duw(i - 1, i);
        if (x < b - 1) duw(i + 1, i);
        if (y > 0) duw(i - b, i);
        if (y < h - 1) duw(i + b, i);
    }
    // vormen: kleine stipjes (< 0,2% van het beeld) tellen niet
    const label = new Int32Array(n);
    const groot: number[] = [];
    let volgende = 0;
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
        if (grootte >= n * 0.002) groot.push(volgende);
    }
    const telt = new Uint8Array(volgende + 1);
    for (const g of groot) telt[g] = 1;
    const punten: [number, number][] = [];
    const rijen = new Map<number, [number, number]>();
    for (let y = 0; y < h; y++) {
        let l = -1, r = -1;
        for (let x = 0; x < b; x++) if (telt[label[y * b + x]]) { if (l < 0) l = x; r = x; }
        if (l >= 0) { punten.push([l, y], [r, y]); rijen.set(y, [l, r]); }
    }
    const masker = new Uint8Array(n);
    if (!punten.length) return masker;
    if (verpakking === 'fles') {
        for (const [y, [l, r]] of flesOmtrek(rijen, h)) for (let x = Math.max(0, Math.ceil(l)); x <= Math.min(b - 1, Math.floor(r)); x++) masker[y * b + x] = 255;
        return masker;
    }
    const omtrek = bolleOmtrek(punten);
    for (let y = 0; y < h; y++) {
        let lo = Infinity, hi = -Infinity;
        for (let k = 0; k < omtrek.length; k++) {
            const [x1, y1] = omtrek[k], [x2, y2] = omtrek[(k + 1) % omtrek.length];
            if (y < Math.min(y1, y2) || y > Math.max(y1, y2)) continue;
            const xs = y1 === y2 ? [x1, x2] : [x1 + ((y - y1) * (x2 - x1)) / (y2 - y1)];
            for (const x of xs) { lo = Math.min(lo, x); hi = Math.max(hi, x); }
        }
        if (lo <= hi) for (let x = Math.ceil(lo); x <= Math.floor(hi); x++) masker[y * b + x] = 255;
    }
    return masker;
}

export async function knipBron(foto: Buffer, verpakking: 'blik' | 'fles' = 'blik'): Promise<KnipUitslag | null> {
    const { data, info } = await sharp(foto).rotate().flatten({ background: '#ffffff' }).raw().toBuffer({ resolveWithObject: true });
    const { width: b, height: h } = info;
    const rgb = new Uint8Array(data.buffer, data.byteOffset, data.length);
    const masker = maskerVanBron(rgb, b, h, undefined, verpakking);
    const geslonken = new Uint8Array(b * h);
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < b - 1; x++) {
        const i = y * b + x;
        geslonken[i] = masker[i] && masker[i - 1] && masker[i + 1] && masker[i - b] && masker[i + b] ? 255 : 0;
    }
    const { data: vaag, info: vi } = await sharp(Buffer.from(geslonken), { raw: { width: b, height: h, channels: 1 } }).blur(1.2).raw().toBuffer({ resolveWithObject: true });
    let x0 = b, y0 = h, x1 = -1, y1 = -1;
    for (let y = 0; y < h; y++) for (let x = 0; x < b; x++) if (masker[y * b + x]) {
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    if (x1 < 0 || x1 - x0 < 20 || y1 - y0 < 40) return null;
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
    const rgba = Buffer.alloc(bw * bh * 4);
    for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
        const s = (y0 + y) * b + (x0 + x), d = (y * bw + x) * 4;
        rgba[d] = data[s * 3]; rgba[d + 1] = data[s * 3 + 1]; rgba[d + 2] = data[s * 3 + 2]; rgba[d + 3] = vaag[s * vi.channels];
    }
    return { data: rgba, breedte: bw, hoogte: bh, achtergrond: randKleur(rgb, b, h) };
}

/**
 * Past de uitgeknipte vorm bij de verpakking? Een blik van 33 cl is van voren
 * ~0,57 zo breed als hoog. Wijkt het meer dan 15% af, dan is de knip mislukt
 * (zoals de rode cirkel van Hero) of is het een andere verpakking.
 */
export function vormKlopt(u: { breedte: number; hoogte: number }, verwacht: number, marge = 0.15): boolean {
    return Math.abs(u.breedte / u.hoogte / verwacht - 1) <= marge;
}
