/** Rekenen met licht: sRGB heen en terug, helderheid en vervagen. Puur, zonder netwerk. */
import { vervaag as vervaagSnel } from '../studio/keten/rechtzetter';

/** De maat waarop de goedgekeurde bewerking is afgesteld (lange kant in pixels). */
export const IJKMAAT = 2212;
export const HELDER = [0.2126, 0.7152, 0.0722] as const;

/** sRGB-byte naar lineair licht. */
export const LINEAIR = Float32Array.from({ length: 256 }, (_, i) => {
    const a = i / 255;
    return a <= 0.04045 ? a / 12.92 : ((a + 0.055) / 1.055) ** 2.4;
});
/** Lineair licht naar sRGB, beide 0 tot 1 (mag boven 1 uitkomen). */
export const naarSrgb = (a: number) => (a <= 0.0031308 ? a * 12.92 : 1.055 * a ** (1 / 2.4) - 0.055);
export const klem = (v: number, min = 0, max = 1) => (v < min ? min : v > max ? max : v);

/** Gauss-vervaging. Groot: drie keer een lopend gemiddelde; klein: de echte kern. */
export function gauss(v: Float32Array, b: number, h: number, sigma: number): Float32Array {
    if (sigma >= 6) {
        const r = Math.round(Math.sqrt(sigma * sigma + 0.25) - 0.5);
        return vervaagSnel(v.slice(), b, h, r, r);
    }
    const r = Math.max(1, Math.ceil(sigma * 3)), kern = new Float32Array(2 * r + 1);
    let som = 0;
    for (let i = -r; i <= r; i++) som += kern[i + r] = Math.exp((-i * i) / (2 * sigma * sigma));
    for (let i = 0; i < kern.length; i++) kern[i] /= som;
    const tussen = new Float32Array(b * h), uit = new Float32Array(b * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < b; x++) {
        let s = 0;
        for (let k = -r; k <= r; k++) s += kern[k + r] * v[y * b + klem(x + k, 0, b - 1)];
        tussen[y * b + x] = s;
    }
    for (let y = 0; y < h; y++) for (let k = -r; k <= r; k++) {
        const van = klem(y + k, 0, h - 1) * b, g = kern[k + r];
        for (let x = 0; x < b; x++) uit[y * b + x] += g * tussen[van + x];
    }
    return uit;
}
