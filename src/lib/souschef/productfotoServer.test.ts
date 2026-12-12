import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { maakWebpVersies } from './productfotoServer';

const plaatje = (w: number, h: number) => sharp({ create: { width: w, height: h, channels: 3, background: '#6B7A3F' } }).jpeg().toBuffer();

describe('maakWebpVersies', () => {
    it('maakt van een telefoonfoto drie WebP-bestanden in zijn eigen verhouding', async () => {
        const v = await maakWebpVersies(await plaatje(1600, 1200));
        expect(v.map((x) => [x.w, x.h])).toEqual([[640, 480], [960, 720], [1024, 768]]);
        for (const x of v) {
            const info = await sharp(x.data).metadata();
            expect([info.format, info.width, info.height]).toEqual(['webp', x.w, x.h]);
        }
    });
    it('een te kleine foto geeft niets', async () => {
        expect(await maakWebpVersies(await plaatje(200, 300))).toEqual([]);
    });
    it('iets wat geen foto is geeft niets, geen crash', async () => {
        expect(await maakWebpVersies(Buffer.from('geen plaatje'))).toEqual([]);
    });
});
