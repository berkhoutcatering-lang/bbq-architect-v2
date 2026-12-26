/** Wat de Beeldkeurder zelf meet (software, gratis). Vóór het rechtzetten: dan liggen masker en foto nog op elkaar. */
import { HELDER, LINEAIR } from './kleur';
import type { Masker } from './masker';

export interface Gemeten {
    /** Hoeveel lichter een smalle strook net buiten het product werd dan de achtergrond verderop, in stops. */
    rand: number;
    /** Hoe ver de kleur van het etiket (bij eten: het product) verschoof, los van licht en witbalans. */
    kleur: number;
}

const DICHTBIJ = [2, 5], VERDEROP = [14, 25];

/** Afstand tot het product in maskerpixels, afgekapt op `max`. */
function afstand(m: Masker, max: number): Uint8Array {
    const uit = new Uint8Array(m.data.length).fill(max);
    let rij = [...m.data.keys()].filter((i) => m.data[i]);
    for (const i of rij) uit[i] = 0;
    for (let d = 1; d < max; d++) {
        const nieuw: number[] = [];
        for (const i of rij) {
            const x = i % m.b;
            for (const j of [x > 0 ? i - 1 : -1, x < m.b - 1 ? i + 1 : -1, i - m.b, i + m.b]) if (j >= 0 && j < uit.length && uit[j] === max) { uit[j] = d; nieuw.push(j); }
        }
        rij = nieuw;
    }
    return uit;
}

/** `etiket`: rijen waar de kleur gelijk moet blijven, als deel van de hoogte. */
export function meet(voor: Uint8Array, na: Uint8Array, b: number, h: number, m: Masker, wit: readonly number[], etiket: { y0: number; y1: number }): Gemeten {
    const ver = afstand(m, VERDEROP[1] + 1), som = { dicht: 0, nDicht: 0, ver: 0, nVer: 0, kleur: 0, nKleur: 0 };
    for (let my = 0; my < m.h; my++) for (let mx = 0; mx < m.b; mx++) {
        const d = ver[my * m.b + mx], dicht = d >= DICHTBIJ[0] && d <= DICHTBIJ[1], weg = d >= VERDEROP[0] && d <= VERDEROP[1];
        const inEtiket = d === 0 && (my + 0.5) / m.h >= etiket.y0 && (my + 0.5) / m.h <= etiket.y1;
        if (!dicht && !weg && !inEtiket) continue;
        const i = (Math.floor(((my + 0.5) * h) / m.h) * b + Math.floor(((mx + 0.5) * b) / m.b)) * 3;
        const v = [0, 1, 2].map((c) => LINEAIR[voor[i + c]] * wit[c]), n = [0, 1, 2].map((c) => LINEAIR[na[i + c]]);
        const Yv = v[0] * HELDER[0] + v[1] * HELDER[1] + v[2] * HELDER[2], Yn = n[0] * HELDER[0] + n[1] * HELDER[1] + n[2] * HELDER[2];
        if (inEtiket) {
            /* In bijna zwart is kleur alleen ruis. */
            if (Yv < 0.01) continue;
            const sv = v[0] + v[1] + v[2], sn = Math.max(1e-6, n[0] + n[1] + n[2]);
            som.kleur += Math.hypot(...v.map((x, c) => x / sv - n[c] / sn)); som.nKleur++;
        } else {
            const stops = Math.log2((Yn + 0.004) / (Yv + 0.004));
            if (dicht) { som.dicht += stops; som.nDicht++; } else { som.ver += stops; som.nVer++; }
        }
    }
    return { rand: som.nDicht && som.nVer ? som.dicht / som.nDicht - som.ver / som.nVer : 0, kleur: som.nKleur ? som.kleur / som.nKleur : 0 };
}
