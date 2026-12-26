/** Testbeelden worden hier getekend: er staan geen foto's van Mathijs in git. */
import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { bewerkFoto, leesFoto, witbalans } from './bewerken';
import { gauss } from './kleur';
import { zoekProduct } from './masker';
import { middenlijn, trekRecht } from './rechtzetten';
import { begrensStanden, type Bewerkstanden } from './standen';

const B = 420, H = 560;
type Kleur = [number, number, number];
/** Een staand blik (licht vlak = etiket) op een plank, met een vast ruispatroon. */
function teken({ b = B, h = H, scheef = 0, muur = [30, 28, 24] as Kleur, blik = [150, 40, 35] as Kleur, plank = [180, 168, 126] as Kleur } = {}) {
    const rgb = Buffer.alloc(b * h * 3);
    for (let y = 0; y < h; y++) for (let x = 0; x < b; x++) {
        const u = (x + 0.5) / b - ((y + 0.5) / h - 0.5) * scheef * (h / b), v = (y + 0.5) / h;
        const inBlik = Math.abs(u - 0.5) < 0.16 && v > 0.25 && v < 0.85, etiket = inBlik && v > 0.5 && v < 0.7;
        const k = etiket ? [225, 215, 190] : inBlik ? blik : v > 0.8 ? plank : muur, ruis = ((Math.floor(u * 200) * 7 + Math.floor(v * 260) * 13) % 5) - 2;
        for (let c = 0; c < 3; c++) rgb[(y * b + x) * 3 + c] = k[c] + ruis;
    }
    return { rgb, b, h };
}
const png = (f: ReturnType<typeof teken>) => sharp(f.rgb, { raw: { width: f.b, height: f.h, channels: 3 } }).png().toBuffer();
const STAND: Bewerkstanden = {
    product: { x: 0.28, y: 0.2, b: 0.44, h: 0.7 }, etiket: { y0: 0.5, y1: 0.7 }, neutraal: { x: 0.1, y: 0.92 },
    witbalans: 0.5, lichtProduct: 0.8, lichtAchtergrond: 0.1, schaduw: 0.1, verzadiging: 1.15,
};
const gemiddeld = (rgb: Uint8Array, b: number, h: number, x0: number, y0: number, x1: number, y1: number) => {
    const s = [0, 0, 0]; let n = 0;
    for (let y = Math.round(y0 * h); y < y1 * h; y++) for (let x = Math.round(x0 * b); x < x1 * b; x++) { for (let c = 0; c < 3; c++) s[c] += rgb[(y * b + x) * 3 + c]; n++; }
    return s.map((k) => k / n);
};
const helder = (k: number[]) => k[0] * 0.2126 + k[1] * 0.7152 + k[2] * 0.0722;

describe('standen', () => {
    it('kapt af en meldt het', () => {
        const { standen, meldingen } = begrensStanden({ ...STAND, lichtProduct: 4, witbalans: -1 }, 'drank');
        expect([standen.lichtProduct, standen.witbalans]).toEqual([1.5, 0]);
        expect(meldingen).toHaveLength(2);
    });
    it.each(['kaas', 'vlees', 'onbekend'] as const)('verzadiging blijft 1,00 bij %s, ook als de AI 1,15 antwoordt', (soort) => {
        expect(begrensStanden(STAND, soort).standen.verzadiging).toBe(1);
    });
    it('een ontbrekende stand verandert niets', () => {
        const { standen, meldingen } = begrensStanden({ ...STAND, lichtProduct: NaN, verzadiging: undefined as never }, 'drank');
        expect([standen.lichtProduct, standen.verzadiging]).toEqual([0, 1]);
        expect(meldingen).toHaveLength(2);
    });
});

describe('witbalans', () => {
    const vlak = (k: Kleur) => { const r = Buffer.alloc(40 * 40 * 3); for (let i = 0; i < r.length; i++) r[i] = k[i % 3]; return r; };
    it('haalt geel uit een wit vlak', () => {
        const g = witbalans(vlak([172, 163, 125]), 40, 40, { x: 0.5, y: 0.5 }, 0.52)!;
        expect(g[2]).toBeGreaterThan(1.1);
        expect(g[0]).toBeLessThan(1);
    });
    it.each([['uitgebeten', [255, 255, 255]], ['bijna zwart', [15, 15, 15]], ['gekleurd', [200, 40, 30]]] as [string, Kleur][])('slaat een vlak over dat %s is', (_, k) => {
        expect(witbalans(vlak(k), 40, 40, { x: 0.5, y: 0.5 }, 0.5)).toBeNull();
    });
});

describe('lezen', () => {
    it('rekent Display P3 om naar sRGB', async () => {
        const bron = await sharp({ create: { width: 20, height: 20, channels: 3, background: { r: 200, g: 60, b: 50 } } }).withIccProfile('p3').png().toBuffer();
        expect((await sharp(bron).metadata()).icc).toBeDefined(); // P3-bytes in het bestand: 186, 69, 57
        const { rgb } = await leesFoto(bron);
        for (let c = 0; c < 3; c++) expect(Math.abs(rgb[c] - [200, 60, 50][c])).toBeLessThanOrEqual(2);
    });
});

describe('masker', () => {
    it('vindt het product en niet de plank', async () => {
        const f = teken(), m = (await zoekProduct(f.rgb, f.b, f.h, STAND.product))!;
        expect(m.deel).toBeCloseTo(0.32 * 0.6, 1);
        const bij = (x: number, y: number) => m.data[Math.floor(y * m.h) * m.b + Math.floor(x * m.b)];
        expect([bij(0.5, 0.4), bij(0.5, 0.6), bij(0.1, 0.9), bij(0.5, 0.1)]).toEqual([1, 1, 0, 0]);
    });
    it('geeft niets terug bij een leeg kader', async () => {
        const f = teken();
        expect(await zoekProduct(f.rgb, f.b, f.h, { x: 0.5, y: 0.5, b: 0, h: 0 })).toBeNull();
    });
});

describe('rechtzetten', () => {
    it.each([-2, 0.63, 1.25])('meet %d graden en zet het recht', async (graden) => {
        const f = teken({ scheef: Math.tan((graden * Math.PI) / 180) });
        const m = (await zoekProduct(f.rgb, f.b, f.h, STAND.product))!;
        expect(middenlijn(m)!.graden).toBeCloseTo(graden, 0);
        expect(Math.abs(middenlijn(m)!.graden - graden)).toBeLessThan(0.2);
        const r = trekRecht(f.rgb, f.b, f.h, middenlijn(m)!.helling, 0.85 * f.h);
        expect(Math.abs(middenlijn((await zoekProduct(r.rgb, f.b, f.h, STAND.product))!)!.graden)).toBeLessThan(0.2);
        /* Binnen het bruikbare deel staat nergens de lege, zwarte wig. */
        for (let y = 0; y < f.h; y += 5) for (const x of [r.bruikbaar.x0, r.bruikbaar.x1 - 1]) expect(r.rgb[(y * f.b + x) * 3]).toBeGreaterThan(10);
    });
});

describe('bewerken', () => {
    it('maakt het product lichter en laat de achtergrond bijna met rust', async () => {
        const f = teken({ muur: [18, 17, 15], blik: [45, 22, 20] });
        const r = await bewerkFoto(await png(f), { standen: STAND, soort: 'drank', producten: 1 });
        const vlak = (rgb: Uint8Array, ...k: [number, number, number, number]) => helder(gemiddeld(rgb, f.b, f.h, ...k));
        expect(vlak(r.rgb, 0.42, 0.3, 0.58, 0.45) / vlak(f.rgb, 0.42, 0.3, 0.58, 0.45)).toBeGreaterThan(1.25);
        expect(vlak(r.rgb, 0.05, 0.1, 0.2, 0.6) / vlak(f.rgb, 0.05, 0.1, 0.2, 0.6)).toBeLessThan(1.15);
        expect(r.uitgebeten.na).toBeLessThan(0.005);
        expect(r.meldingen).toEqual([]);
    });
    it('de verzadiging raakt het etiket niet, het blik wel', async () => {
        const bron = await png(teken()), met = (verzadiging: number) => bewerkFoto(bron, { standen: { ...STAND, verzadiging }, soort: 'drank', producten: 1 });
        const [a, b] = [await met(1), await met(1.15)];
        const verschil = (y0: number, y1: number) => Math.max(...gemiddeld(a.rgb, B, H, 0.4, y0, 0.6, y1).map((k, c) => Math.abs(k - gemiddeld(b.rgb, B, H, 0.4, y0, 0.6, y1)[c])));
        expect(verschil(0.55, 0.65)).toBeLessThan(0.1);
        expect(verschil(0.3, 0.45)).toBeGreaterThan(3);
    });
    it('kaas wordt niet kleuriger en niet rechtgezet', async () => {
        const bron = await png(teken({ scheef: 0.03, blik: [200, 160, 60] })), kaas = (verzadiging: number) => bewerkFoto(bron, { standen: { ...STAND, etiket: null, verzadiging }, soort: 'kaas', producten: 1 });
        const [a, b] = [await kaas(1), await kaas(1.15)];
        expect(a.rgb.equals(b.rgb)).toBe(true);
        expect(a.graden).toBe(0);
        expect(a.bruikbaar).toEqual({ x0: 0, x1: B });
    });
    it('meer dan één product: niet rechtzetten', async () => {
        const r = await bewerkFoto(await png(teken({ scheef: 0.02 })), { standen: STAND, soort: 'drank', producten: 2 });
        expect(r.graden).toBe(0);
    });
    it('te scheef: niet rechtzetten en melden', async () => {
        const r = await bewerkFoto(await png(teken({ scheef: 0.08 })), { standen: { ...STAND, product: { x: 0.2, y: 0.2, b: 0.6, h: 0.7 } }, soort: 'drank', producten: 1 });
        expect(r.graden).toBe(0);
        expect(r.meldingen.join()).toMatch(/niet rechtgezet/);
    });
    it('zonder masker overal hetzelfde licht, met een melding', async () => {
        const bron = await png(teken()), r = await bewerkFoto(bron, { standen: { ...STAND, product: { x: 0.5, y: 0.5, b: 0, h: 0 } }, soort: 'drank', producten: 1 });
        expect(r.masker).toBeNull();
        expect(r.meldingen.join()).toMatch(/overal gelijk/);
        expect(helder(gemiddeld(r.rgb, B, H, 0.05, 0.1, 0.2, 0.6))).toBeGreaterThan(helder([30, 28, 24]) * 1.15);
    });
    it('een foto op dubbele grootte geeft hetzelfde resultaat', async () => {
        const doe = async (f: ReturnType<typeof teken>) => bewerkFoto(await png(f), { standen: STAND, soort: 'drank', producten: 1 });
        const een = await doe(teken({ b: 840, h: 1120 })), twee = await doe(teken({ b: 1680, h: 2240 }));
        for (const [x, y] of [[0.4, 0.3], [0.4, 0.55], [0.05, 0.3], [0.05, 0.85]]) {
            const p = gemiddeld(een.rgb, een.b, een.h, x, y, x + 0.1, y + 0.1), q = gemiddeld(twee.rgb, twee.b, twee.h, x, y, x + 0.1, y + 0.1);
            for (let c = 0; c < 3; c++) expect(Math.abs(p[c] - q[c])).toBeLessThan(2);
        }
        expect(Math.abs(een.graden - twee.graden)).toBeLessThan(0.1);
    });
});

it('vervagen verandert een gelijk vlak niet', () => {
    for (const s of [1.6, 25]) for (const v of gauss(new Float32Array(60 * 60).fill(0.4), 60, 60, s)) expect(v).toBeCloseTo(0.4, 4);
});
