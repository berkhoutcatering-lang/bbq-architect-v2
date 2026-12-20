import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { readFileSync, existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { knipProduct } from '../studiofoto';
import { maatVan, plaatsing, TEMPLATES } from './templates';
import { terugPlakken, verschuiving, zetOpPlaat } from './studio';

const T = TEMPLATES.bier;
const plaat = () => readFileSync(join(process.cwd(), 'public', T.plaat));

describe('templates', () => {
    it('zet een 44cl-blik precies zo groot als de site (1038 px hoog, plank-lijn 1305)', () => {
        const k = plaatsing(T, maatVan('blik', 44)!, true, 0.4);
        expect(k).toEqual({ x: 284, y: 267, b: 457, h: 1038 });
    });
    it('een flesje van 33 cl even hoog als dat blik', () => {
        expect(plaatsing(T, maatVan('fles', 33)!, false, 0.27).h).toBe(1038);
    });
    it('onbekende maat: geen gok', () => {
        expect(maatVan('blik', 75)).toBeNull();
        expect(maatVan(null, 33)).toBeNull();
    });
});

/** Nep-product: grijs blik met zwarte "letters" op wit. */
async function nepProduct() {
    const b = 300, h = 680, d = Buffer.alloc(b * h * 3, 255);
    for (let y = 20; y < 660; y++) for (let x = 40; x < 260; x++) { const i = (y * b + x) * 3; d[i] = d[i + 1] = d[i + 2] = 170; }
    for (let y = 400; y < 410; y++) for (let x = 80; x < 220; x++) { const i = (y * b + x) * 3; d[i] = d[i + 1] = d[i + 2] = 10; }
    return (await knipProduct(await sharp(d, { raw: { width: b, height: h, channels: 3 } }).png().toBuffer()))!;
}

describe('studio', () => {
    it('plakt het echte etiket terug en neemt het licht van Gemini over', async () => {
        const op = await zetOpPlaat(await nepProduct(), plaat(), T, maatVan('blik', 44)!, true);
        // "Gemini": alles iets warmer en donkerder, en het product vaag opnieuw getekend
        const gemini = await sharp(op.png).modulate({ brightness: 0.85 }).tint({ r: 255, g: 235, b: 210 }).blur(3).png().toBuffer();
        expect(await verschuiving(op.png, gemini, T, op.kader)).toBeLessThan(20);
        const uit = await terugPlakken(gemini, op, T);
        const { data, info } = await sharp(uit).raw().toBuffer({ resolveWithObject: true });
        // de letterregel is weer scherp: harde overgang tussen letter en blik
        const k = op.kader, y = k.y + Math.round(k.h * (405 - 20) / 640), x = k.x + Math.round(k.b / 2);
        const px = (xx: number, yy: number) => data[(yy * T.breedte + xx) * info.channels];
        expect(px(x, y)).toBeLessThan(40);                       // letter donker
        expect(px(x, y - 12) - px(x, y)).toBeGreaterThan(60);    // blik ernaast licht: scherp, niet uitgesmeerd
    }, 30000);
    it('merkt het als Gemini het product verschuift', async () => {
        const op = await zetOpPlaat(await nepProduct(), plaat(), T, maatVan('blik', 44)!, true);
        const verschoven = await sharp(op.png).extract({ left: 60, top: 0, width: T.breedte - 60, height: T.hoogte })
            .extend({ left: 0, right: 60, background: '#333' }).png().toBuffer();
        expect(await verschuiving(op.png, verschoven, T, op.kader)).toBeGreaterThan(20);
    }, 30000);
    it('proef op de echte foto (alleen lokaal)', async () => {
        const bron = '/mnt/user-data/uploads/49c9a744-image.png';
        if (!existsSync(bron)) return;
        const op = await zetOpPlaat((await knipProduct(readFileSync(bron)))!, plaat(), T, maatVan('blik', 44)!, true);
        const gemini = await sharp(op.png).modulate({ brightness: 0.82 }).tint({ r: 255, g: 232, b: 205 }).blur(2.5).png().toBuffer();
        writeFileSync('/home/claude/fototest/studio-1-opplaat.png', op.png);
        writeFileSync('/home/claude/fototest/studio-2-gemini-nep.png', gemini);
        writeFileSync('/home/claude/fototest/studio-3-terug.png', await terugPlakken(gemini, op, T));
    }, 30000);
});

describe('zoekProduct', () => {
    it('vindt het product terug, ook als Gemini het licht verandert en het iets verschuift', async () => {
        const { zoekProduct } = await import('./studio');
        const op = await zetOpPlaat(await nepProduct(), plaat(), T, maatVan('blik', 44)!, true);
        const g = await sharp(op.png).modulate({ brightness: 0.8 }).tint({ r: 255, g: 230, b: 200 })
            .extract({ left: 0, top: 0, width: T.breedte - 16, height: T.hoogte - 8 })
            .extend({ left: 16, top: 8, background: '#222' }).png().toBuffer();
        const p = await zoekProduct(op, g, T);
        expect(p.dx).toBe(16);
        expect(p.dy).toBe(8);
        expect(p.score).toBeGreaterThan(0.7);
    }, 30000);
});
