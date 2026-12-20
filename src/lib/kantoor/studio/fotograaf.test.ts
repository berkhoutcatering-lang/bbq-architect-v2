import { describe, expect, it } from 'vitest';
import { BLIKKEN, doelDeel, welkBlik } from './fotograaf';

describe('blikmaten', () => {
    it('kiest het juiste blik uit inhoud en verhouding', () => {
        expect(welkBlik(33, 1.75)).toBe(BLIKKEN['standaard-33']);
        expect(welkBlik(33, 2.5)).toBe(BLIKKEN['sleek-33']);
        expect(welkBlik(44, 2.3)).toBe(BLIKKEN['standaard-44']);
        expect(welkBlik(50, null)).toBe(BLIKKEN['standaard-50']);
    });
    it('Mangofeber (sleek) is hoger dan Easy Cocaine (33) en lager dan Oseka (44)', () => {
        const sleek = doelDeel(BLIKKEN['sleek-33']), laag = doelDeel(BLIKKEN['standaard-33']), hoog = doelDeel(BLIKKEN['standaard-44']);
        expect(sleek).toBeGreaterThan(laag);
        expect(sleek).toBeLessThan(hoog);
    });
});

import sharp from 'sharp';
import { zetOpMaat, VOET_OP } from './fotograaf';

describe('zetOpMaat', () => {
    it('knipt zo dat het product precies het doel vult en de voet op 82% staat', async () => {
        // Nep-foto 1000×1500, donkere achtergrond, licht "blik" van y=500 tot 1100 (40%).
        const W = 1000, H = 1500, d = Buffer.alloc(W * H * 3, 40);
        for (let y = 500; y < 1100; y++) for (let x = 430; x < 570; x++) d.fill(220, (y * W + x) * 3, (y * W + x) * 3 + 3);
        const foto = await sharp(d, { raw: { width: W, height: H, channels: 3 } }).png().toBuffer();
        const r = await zetOpMaat(foto, { boven: 0.335, onder: 0.73, links: 0.43, rechts: 0.57 }, 0.48);
        expect(r.gelukt).toBe(true);
        const { data, info } = await sharp(r.png).greyscale().raw().toBuffer({ resolveWithObject: true });
        const kol = Math.round(info.width / 2);
        let top = -1, bot = -1;
        for (let y = 0; y < info.height; y++) if (data[y * info.width + kol] > 130) { if (top < 0) top = y; bot = y; }
        expect(Math.abs((bot - top) / info.height - 0.48)).toBeLessThan(0.01);
        expect(Math.abs(bot / info.height - VOET_OP)).toBeLessThan(0.01);
    });
    it('weigert als het product te groot is om bij te knippen', async () => {
        const foto = await sharp({ create: { width: 1000, height: 1500, channels: 3, background: '#333' } }).png().toBuffer();
        const r = await zetOpMaat(foto, { boven: 0.05, onder: 0.95, links: 0.4, rechts: 0.6 }, 0.48);
        expect(r.gelukt).toBe(false);
    });
});

describe('maatSjabloon', () => {
    it('tekent het masker met de voet op 82% en op de juiste maat', async () => {
        const { maatSjabloon, BLIKKEN, SJABLOON_SCHAAL } = await import('./fotograaf');
        const set = await sharp({ create: { width: 1000, height: 1500, channels: 3, background: '#202020' } }).jpeg().toBuffer();
        const uit = await maatSjabloon(set, BLIKKEN['standaard-33'], 0.48, 'blik');
        const m = await sharp(uit).metadata();
        expect([m.width, m.height]).toEqual([1000, 1500]);
        const { data, info } = await sharp(uit).greyscale().raw().toBuffer({ resolveWithObject: true });
        let top = -1, bot = -1;
        for (let y = 0; y < info.height; y++) {
            let max = 0;
            for (let x = 0; x < info.width; x++) max = Math.max(max, data[y * info.width + x]);
            if (max > 120) { if (top < 0) top = y; bot = y; }
        }
        expect(Math.abs(bot / 1500 - 0.82)).toBeLessThan(0.01);
        expect(Math.abs((bot - top) / 1500 - 0.48 * SJABLOON_SCHAAL)).toBeLessThan(0.01);
    });
});

describe('legOpPlank', () => {
    const plaat = async (W: number, H: number, achter: number, voor: number) => {
        const d = Buffer.alloc(W * H * 3, 60);
        for (let y = Math.round(achter * H); y < Math.round(voor * H); y++) d.fill(140, y * W * 3, (y + 1) * W * 3);
        for (let y = Math.round(voor * H); y < H; y++) d.fill(20, y * W * 3, (y + 1) * W * 3);
        return sharp(d, { raw: { width: W, height: H, channels: 3 } }).png().toBuffer();
    };
    it('vindt de twee lijnen van de plank', async () => {
        const { tafelLijnen } = await import('./fotograaf');
        const l = await tafelLijnen(await plaat(800, 1200, 0.7, 0.86));
        expect(Math.abs(l.achter - 0.7)).toBeLessThan(0.01);
        expect(Math.abs(l.voor - 0.86)).toBeLessThan(0.01);
    });
    it('legt een verschoven, ingezoomde plank terug op de plek van de set', async () => {
        const { legOpPlank, tafelLijnen } = await import('./fotograaf');
        const doel = { achter: 0.7, voor: 0.86 };
        const r = await legOpPlank(await plaat(1000, 1500, 0.69, 0.855), doel);
        expect(r.gelukt).toBe(true);
        const l = await tafelLijnen(r.png);
        expect(Math.abs(l.achter - 0.7)).toBeLessThan(0.008);
        expect(Math.abs(l.voor - 0.86)).toBeLessThan(0.008);
    });
});

describe('naSchalen', () => {
    it('brengt een te groot product terug naar de doelmaat, met de voet op dezelfde plek', async () => {
        const { naSchalen } = await import('./fotograaf');
        const W = 1600, H = 2400, d = Buffer.alloc(W * H * 3, 70);
        // product van y 960 tot 1968 (42%) en x 700–900; doel 38%
        for (let y = 960; y < 1968; y++) for (let x = 700; x < 900; x++) d.fill(230, (y * W + x) * 3, (y * W + x) * 3 + 3);
        const foto = await sharp(d, { raw: { width: W, height: H, channels: 3 } }).png().toBuffer();
        const set = await sharp({ create: { width: W, height: H, channels: 3, background: { r: 70, g: 70, b: 70 } } }).png().toBuffer();
        const r = await naSchalen(foto, { boven: 0.4, onder: 0.82, links: 700 / W, rechts: 900 / W }, 0.38, set);
        expect(r.factor).toBeLessThan(1);
        const { data } = await sharp(r.png).greyscale().raw().toBuffer({ resolveWithObject: true });
        let top = -1, bot = -1;
        for (let y = 0; y < H; y++) if (data[y * W + 800] > 150) { if (top < 0) top = y; bot = y; }
        expect(Math.abs((bot - top) / H - 0.38)).toBeLessThan(0.01);
        expect(Math.abs(bot / H - 0.82)).toBeLessThan(0.006);
    }, 30000);
});
