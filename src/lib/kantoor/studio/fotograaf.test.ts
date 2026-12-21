import sharp from 'sharp';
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

describe('maakOpzet', () => {
    it('zet een blik op exacte maat (63%), in echte verhouding, met de voet op 82%', async () => {
        const { maakOpzet, BLIKKEN } = await import('./fotograaf');
        // nep-render: grijs blik op wit
        const W = 900, H = 900, d = Buffer.alloc(W * H * 3, 255);
        for (let y = 20; y < 880; y++) for (let x = 280; x < 620; x++) d.fill(90, (y * W + x) * 3, (y * W + x) * 3 + 3);
        const render = await sharp(d, { raw: { width: W, height: H, channels: 3 } }).jpeg().toBuffer();
        const set = await sharp({ create: { width: 1696, height: 2528, channels: 3, background: { r: 200, g: 200, b: 200 } } }).jpeg().toBuffer();
        const { jpg: uit } = await maakOpzet(render, set, BLIKKEN['standaard-44'], 0.63, 'blik');
        const { data, info } = await sharp(uit).greyscale().raw().toBuffer({ resolveWithObject: true });
        expect([info.width, info.height]).toEqual([1600, 2400]);
        let top = -1, bot = -1, l = -1, r = -1;
        for (let y = 0; y < info.height; y++) if (data[y * info.width + 800] < 150) { if (top < 0) top = y; bot = y; }
        for (let x = 0; x < info.width; x++) if (data[1500 * info.width + x] < 150) { if (l < 0) l = x; r = x; }
        expect(Math.abs((bot - top + 1) / 2400 - 0.63)).toBeLessThan(0.01);
        expect(Math.abs((bot + 1) / 2400 - 0.82)).toBeLessThan(0.006);
        expect(Math.abs((r - l + 1) / (bot - top + 1) - 66 / 150)).toBeLessThan(0.02);
    }, 30000);
});

describe('metNaamRegels', () => {
    it('voegt de delen van de Elings-naam toe als ze nog niet gelezen zijn', async () => {
        const { metNaamRegels } = await import('./fotograaf');
        expect(metNaamRegels(['OUTER RANGE', 'IN THE STEEP'], 'In The Steep - DDH Strata')).toEqual(['OUTER RANGE', 'IN THE STEEP', 'DDH STRATA']);
        expect(metNaamRegels([], 'Oseka: Hazy IPA')).toEqual(['OSEKA', 'HAZY IPA']);
    });
});

describe('vergelijkMetOpzet', () => {
    it('ziet dat een gelijke foto klopt en een verschoven foto niet', async () => {
        const { vergelijkMetOpzet } = await import('./fotograaf');
        const maak = async (dy: number) => {
            const W = 1600, H = 2400, d = Buffer.alloc(W * H * 3, 60);
            for (let y = 456 + dy; y < 1968 + dy; y++) for (let x = 467; x < 1133; x++) d.fill(x < 800 ? 220 : 160, (y * W + x) * 3, (y * W + x) * 3 + 3);
            return sharp(d, { raw: { width: W, height: H, channels: 3 } }).png().toBuffer();
        };
        const k = { x: 467, y: 456, b: 666, h: 1512 };
        const a = await maak(0);
        const zelf = await vergelijkMetOpzet(a, a, k);
        expect(zelf.schaal).toBe(1); expect(zelf.dy).toBe(0);
        const weg = await vergelijkMetOpzet(a, await maak(16), k);
        expect(weg.dy).toBe(16);
    }, 60000);
});
