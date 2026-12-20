/**
 * Opzetter (software, gratis). Zet het echte product uit de bronfoto op de
 * exacte maat en plek in de vaste set. Het etiket blijft pixel voor pixel de
 * bronfoto: AI tekent hier niets.
 *
 * Ook maakt hij de uitsnede die de Belichter krijgt. Gemini zoomt zelf in als
 * het product klein is (Hero, 20 dec 2026: een laag 33 cl blik op 48% kwam
 * ~8% groter terug; In The Steep op 63% bleef gelijk). Daarom krijgt Gemini
 * een uitsnede waarin het product ongeveer 65% van de hoogte vult.
 */
import sharp from 'sharp';
import type { Uitsnede } from '../../studiofoto';
import { VOET_OP, vulling, welkBlik, welkeFles, type Blik } from '../fotograaf';

export const BEELD = { breedte: 1600, hoogte: 2400 } as const;
/** Hoeveel van de hoogte het product in de uitsnede voor Gemini vult. */
export const GEMINI_VULLING = 0.65;
/** Bronfoto's wijken soms iets af van de echte verhouding (render, lens). Tot zover volgen we de bron. */
const VERHOUDING_SPEELRUIMTE = 0.06;

export interface Kader { x: number; y: number; b: number; h: number }

export interface Opzet {
    /** De lege set op 1600 × 2400, RGB jpg. */
    set: Buffer;
    /** Set met contactschaduw (code) en het product erop: de vlakke opzet. */
    opzet: Buffer;
    /** Het product op maat, RGBA png. */
    laag: Buffer;
    kader: Kader;
    /** De uitsnede (in beeldpixels) die naar de Belichter gaat. */
    uitsnede: Kader;
    maat: Blik;
    vul: number;
    verpakking: 'blik' | 'fles';
}

export interface Verpakking { verpakking: 'blik' | 'fles'; inhoudCl: number }

/** De uitsnede rond het product, 2:3, met het product op ~65% van de hoogte en de voet op dezelfde relatieve plek. */
export function geminiUitsnede(k: Kader, W = BEELD.breedte, H = BEELD.hoogte, doel = GEMINI_VULLING): Kader {
    if (k.h / H >= doel - 0.03) return { x: 0, y: 0, b: W, h: H };
    const h = Math.min(H, Math.round(k.h / doel));
    const b = Math.min(W, Math.round((h * 2) / 3));
    const voet = k.y + k.h;
    let y = Math.round(voet - VOET_OP * h);
    y = Math.max(0, Math.min(H - h, y));
    let x = Math.round(k.x + k.b / 2 - b / 2);
    x = Math.max(0, Math.min(W - b, x));
    return { x, y, b, h };
}

/** Breedte van het product: de echte doorsnede, maar de bron volgen als die er dichtbij zit. */
export function productBreedte(h: number, maat: Blik, bronVerhouding: number, verpakking: 'blik' | 'fles'): number {
    if (verpakking === 'fles') return Math.round(h * bronVerhouding);
    const echt = maat.diameterMm / maat.hoogteMm;
    const v = Math.min(echt * (1 + VERHOUDING_SPEELRUIMTE), Math.max(echt * (1 - VERHOUDING_SPEELRUIMTE), bronVerhouding));
    return Math.round(h * v);
}

export async function zetOp(product: Uitsnede, setFoto: Buffer, v: Verpakking): Promise<Opzet> {
    const { breedte: W, hoogte: H } = BEELD;
    const verh = product.breedte / product.hoogte;
    const maat = v.verpakking === 'blik' ? welkBlik(v.inhoudCl, 1 / verh) : welkeFles(v.inhoudCl);
    const vul = vulling(v, maat);
    const h = Math.round(vul * H);
    const b = productBreedte(h, maat, verh, v.verpakking);
    const kader: Kader = { x: Math.round((W - b) / 2), y: Math.round(VOET_OP * H) - h, b, h };
    const laag = await sharp(product.data, { raw: { width: product.breedte, height: product.hoogte, channels: 4 } })
        .resize(b, h, { fit: 'fill', kernel: 'lanczos3' }).png().toBuffer();
    const set = await sharp(setFoto).resize(W, H, { fit: 'fill' }).removeAlpha().jpeg({ quality: 95 }).toBuffer();
    const opzet = await sharp(set).composite([{ input: await contactSchaduw(kader), left: 0, top: 0 }, { input: laag, left: kader.x, top: kader.y }])
        .jpeg({ quality: 95 }).toBuffer();
    return { set, opzet, laag, kader, uitsnede: geminiUitsnede(kader), maat, vul, verpakking: v.verpakking };
}

/** Zachte, bijna zwarte ellips onder de voet: overal dezelfde, door code. */
export async function contactSchaduw(k: Kader, W = BEELD.breedte, H = BEELD.hoogte): Promise<Buffer> {
    const cx = k.x + k.b / 2, cy = k.y + k.h - 2;
    return sharp(Buffer.from(
        `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><ellipse cx="${cx}" cy="${cy}" rx="${k.b * 0.6}" ry="${Math.max(8, k.b * 0.05)}" fill="rgb(8,5,3)" fill-opacity="0.55"/></svg>`,
    )).blur(10).png().toBuffer();
}
