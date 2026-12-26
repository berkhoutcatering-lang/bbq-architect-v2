/**
 * Uitsnijder (software, gratis): één bewerkte foto in elke maat. Snijdt nooit
 * door het product, gebruikt nooit de lege wig van het rechtzetten, vergroot
 * niet en verzint geen randen. Past een maat niet, dan valt hij af met een melding.
 */
import sharp from 'sharp';
import type { Bewerkt } from './bewerken';
import type { Kader } from './standen';
import { klem } from './kleur';

/** `boven`: deel dat vrij moet blijven voor logo en header; bij een story zit daar ook de balk van Instagram. */
export const MATEN = [
    { naam: 'post', b: 1080, h: 1350, boven: 0.2 },
    { naam: 'story', b: 1080, h: 1920, boven: 0.25 },
    { naam: 'vierkant', b: 1200, h: 1200, boven: null },
    { naam: 'banner', b: 1800, h: 1200, boven: null },
] as const;
export type Maat = (typeof MATEN)[number];
/** Ruimte rond het product, als deel van de uitsnede. */
export const RUIMTE = 0.05;
/** Zo groot staat het product het liefst in beeld (deel van de hoogte of breedte). */
const VULLING = { metLogo: 0.65, kaal: 0.78 };

export interface Vlak { x: number; y: number; b: number; h: number }
/** Alles in pixels van de bewerkte foto. */
export interface Situatie { b: number; h: number; product: Vlak; bruikbaar: { x0: number; x1: number } }
export interface Uitsnede { naam: Maat['naam']; vlak: Vlak; ruimteVoorLogo: boolean }
export type Uitslag = { ok: true; uitsnede: Uitsnede } | { ok: false; reden: string };

/** De uitsnede die het dichtst bij de gewenste vulling ligt en het hele product bevat. */
function zoek(s: Situatie, maat: Maat, boven: number, vulling: number): Vlak | null {
    const { product: p, bruikbaar } = s, verhouding = maat.h / maat.b, breed = bruikbaar.x1 - bruikbaar.x0;
    const wens = Math.max(p.h / vulling / verhouding, p.b / vulling);
    let beste: Vlak | null = null;
    for (let b = maat.b; b <= breed; b++) {
        const h = Math.round(b * verhouding);
        if (h > s.h) break;
        if (beste && Math.abs(b - wens) >= Math.abs(beste.b - wens)) break; // verder weg wordt het niet beter
        const x0 = Math.ceil(Math.max(bruikbaar.x0, p.x + p.b + RUIMTE * b - b)), x1 = Math.floor(Math.min(bruikbaar.x1 - b, p.x - RUIMTE * b));
        const y0 = Math.ceil(Math.max(0, p.y + p.h + RUIMTE * h - h)), y1 = Math.floor(Math.min(s.h - h, p.y - boven * h));
        if (x0 > x1 || y0 > y1) continue;
        beste = {
            b, h, x: klem(Math.round(p.x + p.b / 2 - b / 2), x0, x1),
            /* In het midden van de ruimte die onder het logo overblijft. */
            y: klem(Math.round(p.y + p.h / 2 - (h * (boven + 1 - RUIMTE)) / 2), y0, y1),
        };
    }
    return beste;
}

/** `dichtbij`: in het shootplan bewust een detailfoto; dan mag de rand door het product. */
export function kiesUitsnede(s: Situatie, maat: Maat, dichtbij = false): Uitslag {
    const breed = s.bruikbaar.x1 - s.bruikbaar.x0;
    if (breed < maat.b || s.h < maat.h) return { ok: false, reden: `de foto is te klein (nodig: ${maat.b} × ${maat.h} pixels)` };
    const uit = (vlak: Vlak, ruimteVoorLogo: boolean): Uitslag => ({ ok: true, uitsnede: { naam: maat.naam, vlak, ruimteVoorLogo } });
    if (maat.boven !== null) {
        const vlak = zoek(s, maat, maat.boven, VULLING.metLogo);
        if (vlak) return uit(vlak, true);
    }
    const vlak = zoek(s, maat, RUIMTE, VULLING.kaal);
    if (vlak) return uit(vlak, false);
    if (!dichtbij) return { ok: false, reden: 'het product past er niet helemaal in' };
    const b = Math.min(breed, Math.floor((s.h * maat.b) / maat.h)), h = Math.min(s.h, Math.round((b * maat.h) / maat.b)), { product: p } = s;
    return uit({ b, h, x: Math.round(klem(p.x + p.b / 2 - b / 2, s.bruikbaar.x0, s.bruikbaar.x1 - b)), y: Math.round(klem(p.y + p.h / 2 - h / 2, 0, s.h - h)) }, false);
}

export interface Beeld extends Uitsnede { b: number; h: number; jpeg: Buffer }

export async function snijdUit(foto: Pick<Bewerkt, 'rgb' | 'b' | 'h' | 'bruikbaar'> & { product: Kader }, opties: { dichtbij?: boolean } = {}): Promise<{ beelden: Beeld[]; meldingen: string[] }> {
    const { b, h, product: p, bruikbaar } = foto;
    const situatie: Situatie = { b, h, bruikbaar, product: { x: p.x * b, y: p.y * h, b: p.b * b, h: p.h * h } };
    const beelden: Beeld[] = [], meldingen: string[] = [];
    for (const maat of MATEN) {
        const keus = kiesUitsnede(situatie, maat, opties.dichtbij);
        if (keus.ok === false) { meldingen.push(`Geen ${maat.naam}: ${keus.reden}.`); continue; }
        const { vlak, ruimteVoorLogo } = keus.uitsnede;
        if (maat.boven !== null && !ruimteVoorLogo) meldingen.push(`De ${maat.naam} heeft geen ruimte voor het logo.`);
        const jpeg = await sharp(foto.rgb, { raw: { width: b, height: h, channels: 3 } })
            .extract({ left: vlak.x, top: vlak.y, width: vlak.b, height: vlak.h })
            .resize(maat.b, maat.h, { fit: 'fill' }).withIccProfile('srgb').jpeg({ quality: 90, chromaSubsampling: '4:4:4' }).toBuffer();
        beelden.push({ ...keus.uitsnede, b: maat.b, h: maat.h, jpeg });
    }
    return { beelden, meldingen };
}
