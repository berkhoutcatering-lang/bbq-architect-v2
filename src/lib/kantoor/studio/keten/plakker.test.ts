import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { BASIS_IDS, BASIS_MAP, laadBasis, papierWit, plak, type Basis, type BasisMeta } from './plakker';

/** Kleine nep-basis: 40 × 60, grijze achtergrond, etiketvlak 20 × 30 midden, uv lineair over het vlak. */
function nepBasis(opties: { schaduw?: number; glans?: number } = {}): Basis {
    const W = 40, H = 60, k = { x: 10, y: 15, b: 20, h: 30 };
    const meta: BasisMeta = { id: '44-papier', blik: '44', afwerking: 'papier', hoogteMm: 150, diameterMm: 66, breedte: W, hoogte: H, kader: k, korrel: 0 };
    const n = k.b * k.h;
    const uv = new Uint16Array(n * 3);
    for (let y = 0; y < k.h; y++) for (let x = 0; x < k.b; x++) {
        const i = y * k.b + x;
        uv[i * 3] = Math.round(((x + 0.5) / k.b) * 65535);
        uv[i * 3 + 1] = Math.round((1 - (y + 0.5) / k.h) * 65535);
        uv[i * 3 + 2] = 65535;
    }
    return {
        meta,
        achter: new Uint8Array(W * H * 3).fill(60),
        schaduw: new Uint8Array(n * 3).fill(Math.round((opties.schaduw ?? 1) * 255)),
        glans: new Uint8Array(n * 3).fill(Math.round((opties.glans ?? 0) * 255)),
        alfa: new Uint8Array(n).fill(255),
        uv,
    };
}

/** Etiket: linkerhelft rood, rechterhelft blauw, met een wit randje (papier). */
async function nepEtiket(): Promise<Buffer> {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="300">
<rect width="200" height="300" fill="#fff"/><rect x="4" y="4" width="96" height="292" fill="#c81e1e"/><rect x="100" y="4" width="96" height="292" fill="#1e3cc8"/></svg>`;
    return sharp(Buffer.from(svg)).png().toBuffer();
}

async function pixel(jpg: Buffer, x: number, y: number): Promise<number[]> {
    const { data, info } = await sharp(jpg).raw().toBuffer({ resolveWithObject: true });
    const p = (y * info.width + x) * info.channels;
    return [data[p], data[p + 1], data[p + 2]];
}

describe('papierWit', () => {
    it('neemt het helderste kanaal, 99,5e percentiel', () => {
        const rgb = new Uint8Array(1000 * 3).fill(100);
        for (let i = 0; i < 10; i++) rgb[i * 3 + 1] = 240;
        // 1% van de pixels is 240 in groen: het 99,5e percentiel valt daarin
        expect(papierWit(rgb)).toBeCloseTo(240 / 255, 3);
    });
    it('grijs papier wordt niet verder opgerekt dan 0,85', () => {
        expect(papierWit(new Uint8Array(300).fill(150))).toBe(0.85);
    });
    it('wit papier telt als 1', () => {
        expect(papierWit(new Uint8Array(300).fill(255))).toBe(1);
    });
});

describe('plak', () => {
    it('zet het etiket via uv op zijn plek: links rood, rechts blauw, buiten het vlak niets', async () => {
        const r = await plak(await nepEtiket(), nepBasis(), { korrel: false, kwaliteit: 100 });
        expect([r.breedte, r.hoogte]).toEqual([40, 60]);
        const links = await pixel(r.jpg, 14, 30), rechts = await pixel(r.jpg, 25, 30), buiten = await pixel(r.jpg, 3, 3);
        expect(links[0]).toBeGreaterThan(150); expect(links[2]).toBeLessThan(80);
        expect(rechts[2]).toBeGreaterThan(150); expect(rechts[0]).toBeLessThan(80);
        for (const c of buiten) expect(Math.abs(c - 60)).toBeLessThan(4);
    });

    it('schaduw vermenigvuldigt, glans telt op', async () => {
        const et = await nepEtiket();
        const vol = await pixel((await plak(et, nepBasis(), { korrel: false, kwaliteit: 100 })).jpg, 14, 30);
        const half = await pixel((await plak(et, nepBasis({ schaduw: 0.5 }), { korrel: false, kwaliteit: 100 })).jpg, 14, 30);
        const glans = await pixel((await plak(et, nepBasis({ glans: 0.2 }), { korrel: false, kwaliteit: 100 })).jpg, 14, 30);
        expect(half[0]).toBeGreaterThan(vol[0] * 0.4); expect(half[0]).toBeLessThan(vol[0] * 0.6);
        expect(glans[2] - vol[2]).toBeGreaterThan(40);
    });

    it('zelfde zaad = zelfde foto', async () => {
        const et = await nepEtiket();
        const b = { ...nepBasis(), meta: { ...nepBasis().meta, korrel: 0.02 } };
        const a1 = await plak(et, b, { zaad: 7 }), a2 = await plak(et, b, { zaad: 7 });
        expect(a1.jpg.equals(a2.jpg)).toBe(true);
    });
});

describe('basissen in public/studio/basis', () => {
    for (const id of BASIS_IDS) {
        it.skipIf(!existsSync(join(BASIS_MAP, id, 'basis.json')))(`${id} laadt en past op elkaar`, async () => {
            const b = await laadBasis(id);
            expect(b.meta.id).toBe(id);
            expect(b.achter.length).toBe(b.meta.breedte * b.meta.hoogte * 3);
            // er zit echt etiket in het kader, en uv loopt van links naar rechts op
            const k = b.meta.kader, y = Math.floor(k.h / 2);
            const u = (x: number) => b.uv[(y * k.b + x) * 3];
            expect(u(Math.floor(k.b * 0.3))).toBeLessThan(u(Math.floor(k.b * 0.7)));
        });
    }
});
