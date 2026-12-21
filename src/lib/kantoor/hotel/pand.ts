/**
 * Het pand: waar elke kamer en elk bureau staat op de tekening
 * public/beeld/pand.webp (1254 × 1254, gemaakt door Mathijs met Gemini).
 * Coördinaten in beeldpixels: x naar rechts, y naar beneden; een plek is
 * waar de voeten van een poppetje staan.
 */
export const PAND = { breed: 1254, hoog: 1254, beeld: '/beeld/pand.webp' } as const;

export interface Plek { x: number; y: number }

export interface PandKamer {
    /** Kamer-slug uit het register, of 'penthouse' / 'bibliotheek'. */
    slug: string;
    /** Rechthoek om de kamer heen: om aan te tikken en om in te zoomen. */
    vak: { x: number; y: number; w: number; h: number };
    /** Waar het naambordje komt (midden boven). */
    naam: Plek;
    /** Stoelen: hier zitten agents te typen. */
    zit: Plek[];
    /** Midden van de vloer: daar staan en lopen de anderen. */
    vloer: Plek;
}

export const PAND_KAMERS: PandKamer[] = [
    { slug: 'penthouse', vak: { x: 375, y: 10, w: 485, h: 290 }, naam: { x: 617, y: 40 }, zit: [{ x: 632, y: 168 }, { x: 482, y: 252 }, { x: 748, y: 248 }], vloer: { x: 620, y: 276 } },
    { slug: 'secretariaat', vak: { x: 195, y: 262, w: 425, h: 240 }, naam: { x: 410, y: 300 }, zit: [{ x: 326, y: 488 }, { x: 517, y: 488 }], vloer: { x: 425, y: 492 } },
    { slug: 'factuur-prijs', vak: { x: 625, y: 262, w: 430, h: 240 }, naam: { x: 840, y: 300 }, zit: [{ x: 736, y: 488 }, { x: 926, y: 484 }], vloer: { x: 832, y: 492 } },
    { slug: 'ontvangst', vak: { x: 5, y: 500, w: 395, h: 310 }, naam: { x: 200, y: 530 }, zit: [{ x: 296, y: 784 }], vloer: { x: 175, y: 788 } },
    { slug: 'bierkenner', vak: { x: 405, y: 520, w: 440, h: 310 }, naam: { x: 625, y: 548 }, zit: [{ x: 522, y: 784 }, { x: 720, y: 780 }], vloer: { x: 625, y: 790 } },
    { slug: 'studio', vak: { x: 850, y: 500, w: 400, h: 310 }, naam: { x: 1050, y: 530 }, zit: [{ x: 956, y: 784 }, { x: 1120, y: 784 }], vloer: { x: 1045, y: 798 } },
    { slug: 'etalage', vak: { x: 150, y: 812, w: 475, h: 268 }, naam: { x: 388, y: 842 }, zit: [{ x: 286, y: 1034 }, { x: 466, y: 1030 }], vloer: { x: 380, y: 1048 } },
    { slug: 'bibliotheek', vak: { x: 630, y: 812, w: 475, h: 268 }, naam: { x: 868, y: 842 }, zit: [{ x: 798, y: 972 }], vloer: { x: 850, y: 1030 } },
    { slug: 'onderhoud', vak: { x: 330, y: 1048, w: 575, h: 205 }, naam: { x: 617, y: 1072 }, zit: [{ x: 441, y: 1228 }, { x: 792, y: 1224 }], vloer: { x: 615, y: 1232 } },
];

/** Zeshoek om de kamer (zoals op de tekening), voor het uitsnijden. */
export function zeshoek(k: PandKamer): string {
    const { x, y, w, h } = k.vak;
    return [[x, y + 0.3 * h], [x + w / 2, y], [x + w, y + 0.3 * h], [x + w, y + 0.86 * h], [x + w / 2, y + h], [x, y + 0.86 * h]].map((p) => p.join(',')).join(' ');
}

export const pandKamer = (slug: string) => PAND_KAMERS.find((k) => k.slug === slug) ?? null;

/** Vloerplekken, als deel van de kamerbreedte: verspreid, twee rijen diep. */
const RONDOM: [number, number][] = [[-0.3, -4], [0.3, -4], [-0.1, 6], [0.12, -34], [-0.2, -38], [0.21, 8], [0, -60], [-0.33, -64], [0.33, -64]];

export interface Bezetting { manager: Plek; reviewer: Plek; agents: { plek: Plek; zit: boolean }[] }

/**
 * Wie staat waar: agents eerst op de stoelen, de rest op de vloer;
 * de manager links op de vloer, de reviewer rechts. Steeds dezelfde plek.
 */
export function bezetting(k: PandKamer, agents: number): Bezetting {
    const vloer = RONDOM.map(([fx, dy]) => ({ x: Math.round(k.vloer.x + fx * k.vak.w), y: k.vloer.y + dy }));
    const manager = vloer[0];
    const reviewer = vloer[1];
    const vrij = vloer.slice(2);
    const uit: Bezetting['agents'] = [];
    for (let i = 0; i < agents; i++) {
        if (i < k.zit.length) uit.push({ plek: k.zit[i], zit: true });
        else uit.push({ plek: vrij[(i - k.zit.length) % vrij.length], zit: false });
    }
    return { manager, reviewer, agents: uit };
}
