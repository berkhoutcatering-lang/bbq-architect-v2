/**
 * De Studio: vaste templates per productsoort (besluit Mathijs, 20 dec 2026:
 * "zo echt mogelijk, zo min mogelijk AI, zonder extra werk").
 *
 * Een template is: een lege plaat (achtergrond), de regels waar en hoe groot
 * het product staat, en de vaste prompt waarmee Gemini alleen licht, schaduw
 * en reflectie echt maakt. Het product zelf (het etiket) blijft altijd de echte
 * foto: de code plakt het na Gemini terug.
 *
 * Bier volgt precies de site (hop-en-bites-website, scripts/maak-bier-*.py):
 * plaat 1024 × 1536, bovenkant 132, plank-lijn 1305, de hoogste fles 26 cm,
 * blikken 23/15 × zo hoog als echt (Mathijs, 2 nov: "maak de blikken even als
 * de flesjes"), de breedte uit de echte doorsnede.
 */

export interface Maat { hoogteCm: number; diameterCm: number }

export interface StudioTemplate {
    id: string;
    naam: string;
    /** Pad in public/ (gelezen van schijf op de server). */
    plaat: string;
    breedte: number;
    hoogte: number;
    /** Bovenrand van de hoogste maat en de lijn waar alles op staat (px). */
    top: number;
    basis: number;
    maxCm: number;
    /** Extra schaal voor blikken (bier). */
    blikFactor: number;
    prompt: string;
    /** Hoe ver Gemini's schaduw rond de voet mag doorwerken (in product-breedtes/-hoogtes). */
    grond?: { rx: number; boven: number; onder: number };
}

export const TEMPLATES: Record<string, StudioTemplate> = {
    bier: {
        id: 'bier',
        naam: 'Bier, fles en blik',
        plaat: 'studio/bier-plaat.png',
        breedte: 1024,
        hoogte: 1536,
        top: 132,
        basis: 1305,
        maxCm: 26,
        blikFactor: 23 / 15,
        prompt: `This is a product photo for a craft beer shop. The beer can or bottle is already placed in the right spot on the studio set: an olive painted wall with thin smoke, a weathered oak plank in front.

Make it look like ONE real photograph taken in this studio:
- add a soft, natural contact shadow where the product touches the plank, and a very faint reflection in the wood;
- let the warm soft light from the left fall on the product, with a gentle darker edge on the right, as on the wall;
- match the colour temperature, contrast and grain of the product to the set.

Do NOT move, resize, rotate or redraw the product. Do NOT change any letter, logo, colour or detail of the label. Do NOT add objects, text, hands, glass or drops. Keep the exact same framing (portrait 2:3).`,
    },
};

/** Standaardmaten (bier-maten.json van de site; nameten bij levering). */
export function maatVan(verpakking: 'blik' | 'fles' | null, inhoudCl: number | null): Maat | null {
    const cl = inhoudCl ?? 33;
    if (verpakking === 'blik') {
        if (cl <= 25) return { hoogteCm: 9.2, diameterCm: 6.6 };
        if (cl <= 35) return { hoogteCm: 11.5, diameterCm: 6.6 };
        if (cl <= 45) return { hoogteCm: 15, diameterCm: 6.6 };
        if (cl <= 50) return { hoogteCm: 16.8, diameterCm: 6.6 };
        return null;
    }
    if (verpakking === 'fles') {
        if (cl <= 35) return { hoogteCm: 23, diameterCm: 6.2 };
        if (cl <= 40) return { hoogteCm: 24.7, diameterCm: 7.0 };
        if (cl <= 50) return { hoogteCm: 26, diameterCm: 7.5 };
        return null;
    }
    return null;
}

/** Waar het product op de plaat komt (px), volgens de regels van de site. */
export function plaatsing(t: StudioTemplate, maat: Maat, blik: boolean, verhouding: number) {
    const pxPerCm = (t.basis - t.top) / t.maxCm;
    const h = Math.round(maat.hoogteCm * pxPerCm * (blik ? t.blikFactor : 1));
    // blik: breedte uit de echte doorsnede; fles: uit de foto zelf (hals en buik verschillen)
    const b = blik ? Math.round(h * maat.diameterCm / maat.hoogteCm) : Math.round(h * verhouding);
    return { x: Math.round((t.breedte - b) / 2), y: t.basis - h, b, h };
}

/**
 * Proef 20 dec 2026 (Mathijs: "Maak ze alle drie maar"): een nieuwe bierplaat met
 * de camera iets van boven, zodat het blik op het blad staat in plaats van op de
 * rand. Drie ondergronden; Gemini tekent de lege plaat één keer, daarna is hij vast.
 */
export const ONDERGRONDEN = {
    eik: 'a thick weathered oak tabletop with visible grain, warm brown, matte',
    leisteen: 'a rough dark natural slate slab with split stone texture, charcoal grey, matte',
    marmer: 'a black marble slab with fine thin white veins, honed with a soft satin sheen, not mirror-like',
} as const;
export type Ondergrond = keyof typeof ONDERGRONDEN;

export function plaatPrompt(o: Ondergrond): string {
    return `Photograph of an EMPTY product photography set for a craft beer shop, portrait 2:3, nothing standing on it.

Camera slightly above table height, looking down about 12 degrees, so the flat top surface of ${ONDERGRONDEN[o]} is clearly visible. The tabletop fills the bottom 28% of the frame; its back edge meets the wall in a straight horizontal line; the front edge is just outside the bottom of the frame.

Background: an olive green hand-painted plaster wall with a few thin wisps of smoke. Warm soft key light from the upper left, gentle falloff into darkness on the right. Moody, real photograph, natural film grain, the wall slightly out of focus.

No objects, no bottles, no glasses, no text, no logos, no people.`;
}

export function proefTemplate(o: Ondergrond): StudioTemplate {
    return {
        ...TEMPLATES.bier,
        id: `bier-${o}`,
        naam: `Bier op ${o}`,
        plaat: '',
        top: 190,
        basis: 1360,
        grond: { rx: 1.4, boven: 0.22, onder: 0.1 },
        prompt: `This is a product photo for a craft beer shop. The beer can or bottle already stands in the right spot on ${ONDERGRONDEN[o]}, in front of an olive wall with thin smoke.

Make it look like ONE real photograph:
- the product stands firmly ON the tabletop: add a dark tight contact shadow at its base and a soft cast shadow falling back and to the right on the surface;
- relight the product with the same warm soft key light from the upper left: brighter left side, clearly darker right side, a little warm bounce from the surface on the bottom of the product;
- match colour temperature, contrast and grain of the product to the set; it must not look brighter or cleaner than the set.

Do NOT move, resize, rotate or redraw the product. Do NOT change any letter, logo, colour or detail of the label. Do NOT add objects, text, hands, glass or drops. Keep the exact same framing (portrait 2:3).`,
    };
}
