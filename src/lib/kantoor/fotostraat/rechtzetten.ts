/**
 * Flessen en blikken rechtzetten: meet de middenlijn uit het masker en trek het
 * beeld een klein beetje scheef. Rijen blijven op hun hoogte, dus de plank blijft liggen.
 */
import type { Masker } from './masker';
import { klem } from './kleur';

export const HOEK_MAX = 3;

export interface Middenlijn {
    /** Zijwaarts per pixel omlaag. */
    helling: number;
    graden: number;
    /** Gemiddelde afstand van het midden tot de lijn, als deel van de productbreedte. */
    spreiding: number;
}

/** De lijn door het midden van het product; leeg bij te weinig houvast. */
export function middenlijn(m: Masker): Middenlijn | null {
    const punten: { y: number; x: number; breed: number }[] = [];
    for (let y = 0; y < m.h; y++) {
        let l = -1, r = -1;
        for (let x = 0; x < m.b; x++) if (m.data[y * m.b + x]) { if (l < 0) l = x; r = x; }
        if (l >= 0) punten.push({ y, x: (l + r) / 2, breed: r - l + 1 });
    }
    /* Boven- en onderrand zijn rond of missen een hoek: 5% eraf. */
    const rand = Math.round(punten.length * 0.05), p = punten.slice(rand, punten.length - rand);
    if (p.length < 40) return null;
    /* Van het bovenste naar het onderste derde deel: daartussen mist het masker bij donker glas wel eens een rand.
       De mediaan zorgt dat een uitschieter niet meetrekt. */
    const derde = Math.floor(p.length / 3), ver = p.length - derde, mediaan = (v: number[]) => v.sort((q, r) => q - r)[v.length >> 1];
    const helling = mediaan(Array.from({ length: derde }, (_, i) => (p[i + ver].x - p[i].x) / (p[i + ver].y - p[i].y)));
    const nul = mediaan(p.map((q) => q.x - helling * q.y));
    const breed = mediaan(p.map((q) => q.breed));
    const spreiding = p.reduce((s, q) => s + Math.abs(q.x - helling * q.y - nul), 0) / p.length / breed;
    return { helling, graden: (Math.atan(helling) * 180) / Math.PI, spreiding };
}

const kubisch = (t: number) => { const a = -0.75, x = Math.abs(t); return x <= 1 ? ((a + 2) * x - (a + 3)) * x * x + 1 : x < 2 ? ((a * x - 5 * a) * x + 8 * a) * x - 4 * a : 0; };

/** Schuift elke rij zijwaarts; rij `anker` blijft staan. Wat leeg wordt, is zwart en valt buiten `bruikbaar`. */
export function trekRecht(rgb: Uint8Array, b: number, h: number, helling: number, anker: number): { rgb: Buffer; bruikbaar: { x0: number; x1: number } } {
    const uit = Buffer.alloc(rgb.length);
    for (let y = 0; y < h; y++) {
        const d = helling * (anker - y);
        for (let x = 0; x < b; x++) {
            const bron = x - d;
            if (bron < 0 || bron > b - 1) continue;
            const x0 = Math.floor(bron), t = bron - x0;
            const g = [kubisch(1 + t), kubisch(t), kubisch(1 - t), kubisch(2 - t)];
            for (let c = 0; c < 3; c++) {
                let s = 0;
                for (let k = 0; k < 4; k++) s += g[k] * rgb[(y * b + klem(x0 - 1 + k, 0, b - 1)) * 3 + c];
                uit[(y * b + x) * 3 + c] = klem(Math.round(s), 0, 255);
            }
        }
    }
    const boven = helling * anker, onder = helling * (anker - (h - 1));
    return { rgb: uit, bruikbaar: { x0: Math.ceil(Math.max(0, boven, onder)), x1: b - Math.ceil(Math.max(0, -boven, -onder)) } };
}
