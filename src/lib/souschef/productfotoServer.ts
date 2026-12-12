// Van de foto uit het gesprek naar WebP-bestanden voor winkel, kassa en website.
import 'server-only';
import sharp from 'sharp';
import { fotoMaten } from './productfoto';

export interface WebpVersie { w: number; h: number; data: Buffer }

/** Leeg = geen bruikbare foto (te klein, of geen plaatje). */
export async function maakWebpVersies(bron: Buffer): Promise<WebpVersie[]> {
    try {
        /* rotate(): een telefoonfoto ligt soms gekanteld in het bestand; zo staat hij recht. */
        const recht = await sharp(bron).rotate().toBuffer({ resolveWithObject: true });
        const maten = fotoMaten(recht.info.width, recht.info.height);
        return await Promise.all(maten.map(async (m) => ({ ...m, data: await sharp(recht.data).resize(m.w, m.h, { fit: 'fill' }).webp({ quality: 82 }).toBuffer() })));
    } catch {
        return [];
    }
}
