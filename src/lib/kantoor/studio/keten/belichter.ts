/**
 * Belichter (Gemini-beeldmodel, instelbaar). Krijgt de uitsnede van de opzet en maakt er
 * één echte studiofoto van: licht, glans, contactschaduw. Wat hij met de
 * letters doet, telt niet: de Rechtzetter neemt van hem alleen het licht over
 * en zet het echte etiket terug. Eén aanroep per poging (prijs per model: BELICHTERS).
 */
import sharp from 'sharp';
import { maakMetBeelden } from '../gemini';

/** Toegestane modellen met prijs per 2K-beeld in USD (prijslijst van Google, gecontroleerd 25 dec 2026). */
export const BELICHTERS = {
    'gemini-3-pro-image': 0.134,
    'gemini-nano-banana-3': 0.0504,
} as const;
export type BelichterModel = keyof typeof BELICHTERS;
/** Nano Banana 3: op Hero liet hij het blik precies staan, met echter licht en voor minder dan de helft (25 dec 2026). */
export const BELICHTER_STANDAARD: BelichterModel = 'gemini-nano-banana-3';

/**
 * Welk model? Eerst de keuze per foto, dan BELICHTER_MODEL op de server, dan de
 * standaard. Een onbekende naam geeft een fout: nooit stil een ander (duurder) model.
 */
export function kiesBelichterModel(keuze?: string | null, server: string | undefined = process.env.BELICHTER_MODEL): BelichterModel {
    const naam = keuze?.trim() || server?.trim() || BELICHTER_STANDAARD;
    if (!Object.hasOwn(BELICHTERS, naam)) throw new Error(`onbekend fotomodel "${naam}" (kies uit: ${Object.keys(BELICHTERS).join(', ')})`);
    return naam as BelichterModel;
}

export function belichterPrompt(verpakking: 'blik' | 'fles'): string {
    const ding = verpakking === 'blik' ? 'aluminium beer can' : 'glass beer bottle';
    return `Image 1 is a product placed flat on a studio set: an olive plaster wall and a dark steel tabletop. Turn it into ONE real studio photograph by changing only the light.

- Keep the ${ding} exactly where it is, at exactly the same size, height and width. Do not zoom, crop, move, tilt or reshape anything. Keep the framing and the tabletop edges exactly as in Image 1.
- Light the ${ding} like the set: soft warm key light from the upper left, a gentle darker edge on the right, soft vertical highlights along the curved ${verpakking === 'blik' ? 'metal' : 'glass'}.
- Give it a soft, grounded contact shadow on the tabletop right under and behind the base.
- Keep the whole front label evenly lit: no hotspot or bright reflection over the printed area.
- No condensation drops, no added objects, no added text.

Authentic commercial product photography, natural film grain. Portrait 2:3.`;
}

export type Belichter = (uitsnede: Buffer, prompt: string) => Promise<Buffer>;

/** De echte Belichter: Gemini, temperatuur laag, 2K. */
export const geminiBelichter = (model: BelichterModel): Belichter => (uitsnede, prompt) =>
    maakMetBeelden([{ data: uitsnede, mime: 'image/jpeg' }], prompt, { model, grootte: '2K', temperatuur: 0.2 });

/**
 * Droog (gratis): geen Gemini. Geeft de uitsnede terug met een zachte
 * lichtval van links, zodat de rest van de keten te testen is.
 */
export const droogBelichter: Belichter = async (uitsnede) => {
    const m = await sharp(uitsnede).metadata();
    const W = m.width!, H = m.height!;
    const verloop = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><defs><linearGradient id="g" x1="0" x2="1"><stop offset="0" stop-color="#fff" stop-opacity="0.10"/><stop offset="0.55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.22"/></linearGradient></defs><rect width="${W}" height="${H}" fill="url(#g)"/></svg>`);
    return sharp(uitsnede).composite([{ input: verloop }]).jpeg({ quality: 95 }).toBuffer();
};
