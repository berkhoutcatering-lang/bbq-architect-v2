import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { bolleOmtrek, knipProduct, productMasker, zetInStudio } from './studiofoto';

/** Wit vlak met een "blik": grijs, lichte rand (bijna wit), en zwarte "letters". */
function nepFoto(b = 200, h = 300) {
    const d = new Uint8Array(b * h * 3).fill(255);
    const zet = (x: number, y: number, v: number) => { const i = (y * b + x) * 3; d[i] = d[i + 1] = d[i + 2] = v; };
    for (let y = 40; y < 260; y++) for (let x = 60; x < 140; x++) zet(x, y, 150);
    for (let y = 40; y < 260; y += 2) { zet(60, y, 240); zet(139, y, 240); } // rand hier en daar bijna wit (glans), mag niet wegvallen
    for (let y = 120; y < 130; y++) for (let x = 80; x < 120; x++) zet(x, y, 10); // "letters"
    zet(5, 5, 0); // los stofje: geen product
    return { d, b, h };
}

describe('studiofoto', () => {
    it('bolle omtrek van een vierkant met een punt erin', () => {
        expect(bolleOmtrek([[0, 0], [10, 0], [10, 10], [0, 10], [5, 5]])).toHaveLength(4);
    });
    it('masker pakt het hele blik, ook de lichte rand, en niet het stofje', () => {
        const { d, b, h } = nepFoto();
        const m = productMasker(d, b, h);
        expect(m[100 * b + 60]).toBe(255);   // glansplek links
        expect(m[100 * b + 139]).toBe(255);  // lichte rand rechts
        expect(m[125 * b + 100]).toBe(255);  // letters
        expect(m[5 * b + 5]).toBe(0);        // stofje
        expect(m[10 * b + 100]).toBe(0);     // wit boven het blik
    });
    it('knippen houdt de pixels van het etiket precies gelijk', async () => {
        const { d, b, h } = nepFoto();
        const png = await sharp(Buffer.from(d), { raw: { width: b, height: h, channels: 3 } }).png().toBuffer();
        const u = (await knipProduct(png))!;
        expect(u.breedte).toBe(80);
        expect(u.hoogte).toBe(220);
        const i = ((125 - 40) * u.breedte + (100 - 60)) * 4;
        expect([u.data[i], u.data[i + 3]]).toEqual([10, 255]); // letterpixel echt en dekkend
    });
    it('geeft null bij een leeg wit vel', async () => {
        const png = await sharp({ create: { width: 100, height: 100, channels: 3, background: '#ffffff' } }).png().toBuffer();
        expect(await knipProduct(png)).toBeNull();
    });
    it('zet het product op een vierkante achtergrond', async () => {
        const { d, b, h } = nepFoto();
        const png = await sharp(Buffer.from(d), { raw: { width: b, height: h, channels: 3 } }).png().toBuffer();
        const achter = await sharp({ create: { width: 800, height: 600, channels: 3, background: '#202020' } }).png().toBuffer();
        const uit = await zetInStudio((await knipProduct(png))!, achter, { zijde: 600 });
        const meta = await sharp(uit).metadata();
        expect([meta.width, meta.height]).toEqual([600, 600]);
    });
});
