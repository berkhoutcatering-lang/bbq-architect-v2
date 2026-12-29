/**
 * Laatste stap van de Studio: het product op de vaste plank van de winkel
 * (olijfgroene muur, houten plank), net als alle bierfoto's op hopbites.nl.
 * Alleen software: geen AI, € 0, altijd dezelfde uitkomst.
 *
 *  - blik: de Plakker zet het platte etiket op het basisblik; product.png van
 *    die basis (masker van het hele blik) knipt het blik daarna los;
 *  - fles: komt al los binnen (RGBA), bijvoorbeeld uit de Knipper.
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import type { Uitsnede } from '../../studiofoto';
import { zetOpPlaat } from '../studio';
import { TEMPLATES, type Maat } from '../templates';
import { BASIS_MAP, laadBasis, plak, type BasisId } from './plakker';

/** Snijdt een los product (RGBA) strak op zijn eigen rand af. */
export async function strak(png: Buffer): Promise<Uitsnede> {
    const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const { width: b, height: h } = info;
    let x0 = b, y0 = h, x1 = -1, y1 = -1;
    for (let y = 0; y < h; y++) for (let x = 0; x < b; x++) if (data[(y * b + x) * 4 + 3] > 128) {
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    if (x1 < 0) throw new Error('het product is leeg');
    const breedte = x1 - x0 + 1, hoogte = y1 - y0 + 1;
    const uit = await sharp(data, { raw: { width: b, height: h, channels: 4 } }).extract({ left: x0, top: y0, width: breedte, height: hoogte }).raw().toBuffer();
    return { data: uit, breedte, hoogte };
}

/** Een los product op de plank, op ware hoogte. */
export async function opPlank(product: Uitsnede, maat: Maat, blik: boolean): Promise<Buffer> {
    const T = TEMPLATES.bier;
    const plaat = await readFile(join(process.cwd(), 'public', T.plaat));
    return (await zetOpPlaat(product, plaat, T, maat, blik)).png;
}

/** Plat etiket → blik → op de plank. */
export async function blikOpPlank(etiket: Buffer, id: BasisId, map = BASIS_MAP): Promise<Buffer> {
    const basis = await laadBasis(id, map);
    const { jpg, breedte, hoogte } = await plak(etiket, basis, { kwaliteit: 98 });
    const masker = await sharp(await readFile(join(map, id, 'product.png'))).extractChannel(0).raw().toBuffer({ resolveWithObject: true });
    if (masker.info.width !== breedte || masker.info.height !== hoogte) throw new Error(`basis ${id}: product.png heeft de verkeerde maat`);
    const rgb = await sharp(jpg).removeAlpha().raw().toBuffer();
    const rgba = Buffer.alloc(breedte * hoogte * 4);
    for (let i = 0; i < breedte * hoogte; i++) {
        rgb.copy(rgba, i * 4, i * 3, i * 3 + 3);
        rgba[i * 4 + 3] = masker.data[i];
    }
    const los = await sharp(rgba, { raw: { width: breedte, height: hoogte, channels: 4 } }).png().toBuffer();
    return opPlank(await strak(los), { hoogteCm: basis.meta.hoogteMm / 10, diameterCm: basis.meta.diameterMm / 10 }, true);
}
