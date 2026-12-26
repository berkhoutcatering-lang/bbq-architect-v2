/**
 * Fotobewerker (software, gratis): licht, kleur en recht. Geen beeld-AI; er komt
 * niets bij en er gaat niets weg. De volgorde en de getallen komen uit de
 * bewerking die Mathijs in december 2026 goedkeurde.
 */
import sharp from 'sharp';
import { gauss, HELDER, IJKMAAT, klem, LINEAIR, naarSrgb } from './kleur';
import { opMaat, zoekProduct, type Masker } from './masker';
import { meet, type Gemeten } from './meten';
import { HOEK_MAX, middenlijn, trekRecht } from './rechtzetten';
import { begrensStanden, type Bewerkstanden, type Kader, type Productsoort } from './standen';

/** Grotere foto's gaan eerst hiernaartoe: meer kost te veel geheugen. */
export const WERKMAAT = 4032;
/** Zoveel mag de middenlijn slingeren (deel van de productbreedte) om nog te vertrouwen. */
const SPREIDING_MAX = 0.06;

export interface Opdracht {
    standen: Bewerkstanden;
    soort: Productsoort;
    /** Aantal producten op de foto; alleen bij precies één wordt er rechtgezet. */
    producten: number;
}
export interface Bewerkt {
    /** sRGB, drie bytes per pixel. */
    rgb: Buffer;
    b: number;
    h: number;
    /** Het productkader ná het rechtzetten, als deel van de foto; leeg als het kader onbekend was. */
    product: Kader | null;
    /** Kolommen zonder lege wig, in pixels; x1 telt niet mee. */
    bruikbaar: { x0: number; x1: number };
    graden: number;
    /** Deel van het product dat wit uitgebeten is. */
    uitgebeten: { voor: number; na: number };
    masker: Masker | null;
    /** Voor de Beeldkeurder; leeg zonder masker. */
    gemeten: Gemeten | null;
    meldingen: string[];
}

/** Rechtop en in sRGB, ook als de telefoon in Display P3 opslaat. */
export async function leesFoto(bron: Buffer): Promise<{ rgb: Buffer; b: number; h: number }> {
    const { data, info } = await sharp(bron).rotate().resize(WERKMAAT, WERKMAAT, { fit: 'inside', withoutEnlargement: true })
        .toColourspace('srgb').flatten({ background: '#fff' }).raw().toBuffer({ resolveWithObject: true });
    return { rgb: data, b: info.width, h: info.height };
}

/** Versterking per kleur, of leeg als de plek geen wit of grijs kan zijn. */
export function witbalans(rgb: Uint8Array, b: number, h: number, plek: { x: number; y: number }, sterkte: number): number[] | null {
    const r = Math.max(2, Math.round((7 * Math.max(b, h)) / IJKMAAT)), cx = klem(Math.round(plek.x * b), r, b - 1 - r), cy = klem(Math.round(plek.y * h), r, h - 1 - r);
    const som = [0, 0, 0];
    let wit = 0;
    for (let y = cy - r; y <= cy + r; y++) for (let x = cx - r; x <= cx + r; x++) {
        const i = (y * b + x) * 3;
        for (let c = 0; c < 3; c++) som[c] += LINEAIR[rgb[i + c]];
        if (Math.max(rgb[i], rgb[i + 1], rgb[i + 2]) >= 254) wit++;
    }
    const n = (2 * r + 1) ** 2, v = som.map((s) => s / n), Y = v[0] * HELDER[0] + v[1] * HELDER[1] + v[2] * HELDER[2];
    if (wit / n > 0.05 || Y < 0.02 || Math.max(...v) / Math.max(1e-5, Math.min(...v)) > 3) return null;
    const g = v.map((k) => (Y / k) ** sterkte), Yg = (g[0] * v[0] * HELDER[0] + g[1] * v[1] * HELDER[1] + g[2] * v[2] * HELDER[2]) / Y;
    return g.map((k) => k / Yg);
}

export async function bewerkFoto(bron: Buffer, op: Opdracht): Promise<Bewerkt> {
    const { rgb, b, h } = await leesFoto(bron);
    const { standen: s, meldingen } = begrensStanden(op.standen, op.soort);
    const n = b * h, maat = Math.max(b, h) / IJKMAAT;

    const wit = s.neutraal && s.witbalans > 0 ? witbalans(rgb, b, h, s.neutraal, s.witbalans) : [1, 1, 1];
    if (!wit) meldingen.push('Geen bruikbare witte of grijze plek; de kleur is niet gecorrigeerd.');
    const [gr, gg, gb] = wit ?? [1, 1, 1];

    let gevonden: Masker | null = null;
    if (s.product) try {
        gevonden = await zoekProduct(rgb, b, h, s.product);
        if (!gevonden) meldingen.push('Het product is niet goed vrij te vinden; het licht is overal gelijk aangepast.');
    } catch (e) {
        /* Een storing is iets anders dan "niet gevonden": apart melden, anders valt hij nooit op. */
        console.error('[fotostraat] vrijstaand maken mislukt', e);
        meldingen.push('Het vrijstaand maken gaf een storing; het licht is overal gelijk aangepast.');
    }
    /* Zonder masker telt alles als product: overal hetzelfde licht, geen vlek. */
    const m = gevonden ? gauss(opMaat(gevonden, b, h, Math.round(6 * maat)), b, h, 4 * maat) : new Float32Array(n).fill(1);

    const Y = new Float32Array(n);
    for (let i = 0; i < n; i++) Y[i] = LINEAIR[rgb[i * 3]] * gr * HELDER[0] + LINEAIR[rgb[i * 3 + 1]] * gg * HELDER[1] + LINEAIR[rgb[i * 3 + 2]] * gb * HELDER[2];

    /* Licht: product en achtergrond apart, donkere delen open, hooglichten met een zachte schouder. */
    const T = 0.55;
    const kleur = new Float32Array(n * 3), L = new Float32Array(n);
    {
        const basis = gauss(Y, b, h, 25 * maat);
        for (let i = 0; i < n; i++) {
            const k = 2 ** (s.lichtAchtergrond + (s.lichtProduct - s.lichtAchtergrond) * m[i]) * (1 + s.schaduw * 4 * m[i] * Math.exp(-basis[i] / 0.03));
            const y2 = Y[i] * k, y3 = y2 > T ? T + (1 - T) * (1 - Math.exp(-(y2 - T) / (1 - T))) : y2, f = y3 / Math.max(Y[i], 1e-5);
            const r = naarSrgb(LINEAIR[rgb[i * 3]] * gr * f), g = naarSrgb(LINEAIR[rgb[i * 3 + 1]] * gg * f), bl = naarSrgb(LINEAIR[rgb[i * 3 + 2]] * gb * f);
            kleur[i * 3] = r; kleur[i * 3 + 1] = g; kleur[i * 3 + 2] = bl;
            L[i] = r * HELDER[0] + g * HELDER[1] + bl * HELDER[2];
        }
    }

    const grof = gauss(L, b, h, 30 * maat), fijn = gauss(L, b, h, 1.6 * maat);
    /* Waar de kleur van het product met rust blijft: het etiket, en bij eten het hele product.
       Weten we niet waar het etiket zit, dan blijft alles met rust. */
    const zacht = Math.max(1, 8 * maat), e0 = (s.etiket?.y0 ?? 1) * h, e1 = (s.etiket?.y1 ?? 0) * h;
    let klaar: Uint8Array = new Uint8Array(n * 3);
    for (let y = 0; y < h; y++) {
        const inEtiket = op.soort !== 'drank' || !s.product ? 1 : s.etiket ? klem(Math.min(y - e0, e1 - y) / zacht + 1) : 0;
        for (let x = 0; x < b; x++) {
            const i = y * b + x, l = L[i], mm = m[i], midden = klem(l * (1 - l) * 4);
            const l2 = Math.max(0, l + 0.1 * (l - 0.35) * midden + mm * 0.12 * (l - grof[i]) * midden + mm * 0.35 * (l - fijn[i]) * klem((l - 0.12) / 0.2));
            const rust = mm * inEtiket, blauw = klem((kleur[i * 3 + 2] - kleur[i * 3 + 1]) / 0.05);
            const c = klem(l2 / Math.max(l, 0.02), 0, 1.6) * (1 - 0.65 * blauw * (1 - rust)) * (1 + (s.verzadiging - 1) * (1 - rust));
            for (let k = 0; k < 3; k++) klaar[i * 3 + k] = klem(l2 + (kleur[i * 3 + k] - l) * c) * 255 + 0.5;
        }
    }

    /* Tellen vóór het rechtzetten: dan liggen masker en foto nog op elkaar. */
    const inMasker = (i: number) => !gevonden || gevonden.data[Math.floor((Math.floor(i / b) * gevonden.h) / h) * gevonden.b + Math.floor(((i % b) * gevonden.b) / b)] > 0;
    let tel = 0, voor = 0, na = 0;
    for (let i = 0; i < n; i++) if (inMasker(i)) {
        tel++;
        if (Math.min(rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2]) >= 254) voor++;
        if (Math.min(klaar[i * 3], klaar[i * 3 + 1], klaar[i * 3 + 2]) >= 254) na++;
    }

    /* Bij drank zonder bekend etiket is er geen vlak waarvan de kleur gelijk moet blijven. */
    const vast = op.soort !== 'drank' ? { y0: 0, y1: 1 } : s.etiket ?? { y0: 1, y1: 0 };
    const gemeten = gevonden && meet(rgb, klaar, b, h, gevonden, [gr, gg, gb], vast);

    let graden = 0, bruikbaar = { x0: 0, x1: b }, product = s.product;
    const p = s.product;
    const lijn = gevonden && op.soort === 'drank' && op.producten === 1 ? middenlijn(gevonden) : null;
    if (lijn && (Math.abs(lijn.graden) > HOEK_MAX || lijn.spreiding > SPREIDING_MAX)) {
        meldingen.push('Het product staat te scheef of de rand is onduidelijk; het is niet rechtgezet.');
    } else if (lijn && p) {
        const anker = Math.min(h - 1, (p.y + p.h) * h);
        const recht = trekRecht(klaar, b, h, lijn.helling, anker);
        klaar = recht.rgb; bruikbaar = recht.bruikbaar; graden = lijn.graden;
        /* Het kader schuift mee: de bovenkant het verst, de onderkant blijft staan. */
        const top = lijn.helling * (anker - p.y * h) / b, x0 = klem(p.x + Math.min(0, top)), x1 = klem(p.x + p.b + Math.max(0, top));
        product = { ...p, x: x0, b: x1 - x0 };
    }

    return { rgb: Buffer.from(klaar.buffer, klaar.byteOffset, klaar.byteLength), b, h, product, bruikbaar, graden, uitgebeten: { voor: voor / Math.max(1, tel), na: na / Math.max(1, tel) }, masker: gevonden, gemeten, meldingen };
}
