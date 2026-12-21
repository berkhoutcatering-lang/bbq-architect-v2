/**
 * Fotoprompt voor Gemini (beeld): van Mathijs' telefoonfoto naar een
 * webshopfoto in één vaste huisstijl. Getest 20 dec 2026 op Outer Range
 * In The Steep (blik 44cl): Gemini heeft deze lange, beschrijvende versie
 * nodig; korte prompts gaven een vlak, getekend blik.
 *
 * De agent vult alleen de velden in uit de factuur; de rest blijft gelijk,
 * zodat elk bier op de site dezelfde stijl krijgt.
 */

export interface FotoVelden {
    biernaam: string;
    brouwerij: string;
    verpakking: 'blik' | 'fles' | null;
    inhoudCl: number | null;
}

export function fotoPrompt(v: FotoVelden): string {
    const fles = v.verpakking === 'fles';
    const ding = fles ? 'bottle' : 'can';
    const maat = v.inhoudCl ? `${v.inhoudCl}cl ${ding}` : ding;
    const materiaal = fles
        ? 'Real glass with natural highlights, the beer colour visible through the glass, cap sharp and straight.'
        : 'Real brushed aluminium with soft vertical reflections and a clean silver rim.';
    return `You are a professional product photographer editing a reference photo for a craft beer webshop.

REFERENCE: The uploaded photo shows a ${maat} of ${v.biernaam} by ${v.brouwerij}.
This exact product must appear in the final image.

LABEL — MOST IMPORTANT RULE:
Reproduce the label exactly as it appears in the reference photo: same artwork, same colours,
same logo, same fonts, same position of every element. Do not redraw, simplify, restyle or
"improve" the artwork. Do not add, remove or change any words. The large text on the front
must be perfectly sharp and readable. The small text on the side of the label must stay
slightly out of focus and must never be invented or rewritten.

THE PRODUCT:
The ${ding} stands upright, perfectly straight, centred in the frame, seen straight
from the front at eye level, label facing the camera. It looks ice cold: fine condensation
droplets of different sizes on the ${fles ? 'glass' : 'metal'} and a few on the label, one or two small drops
running down. ${materiaal}

SET:
The product stands on a dark, rustic oak table with visible wood grain, filling the bottom
fifth of the image, slightly out of focus towards the front edge. Background: a dark charcoal
wall with a subtle texture, softly blurred, with a gentle warm glow right behind the product
so it stands out and the image has depth. No other objects, no glass, no food, no people,
no text, no logo, no watermark.

LIGHT:
Studio lighting. A large soft key light from the front left at 45 degrees, a narrow strip light
behind on the right that draws a clearly visible thin bright rim along the whole right edge of
the ${ding}, and a soft fill from the front so the label is evenly lit without glare. Warm neutral
colour temperature (about 4500K). A soft natural shadow on the table behind and under the product.

CAMERA:
Shot with a full-frame camera and an 85mm lens at f/8, ISO 100. Ultra sharp from top to bottom
of the product, high detail, realistic textures, natural contrast, no HDR look, no plastic or
illustrated look. It must look like a real photograph, not a render.

OUTPUT: Square 1:1, high resolution, the product taking up about 75% of the image height.`;
}
