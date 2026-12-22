/**
 * Het hotel in Blender: rekenwerk voor kamers en poppetjes (geen React, geen DB).
 *
 * De beelden komen uit public/beeld/blender/ (zie docs/kantoor/blender.md):
 * per kamer een PNG voor dag en avond, losse voorgronden en lagen, en een JSON
 * met looproute, verboden vlakken en plekken. Per poppetje een spritesheet.
 *
 * Regels:
 * - De status hoort bij de opdracht, niet bij het poppetje. Een poppetje laat
 *   alleen zien wat zijn opdracht doet (rijVoorStatus).
 * - Hooguit MAX_ZICHTBAAR poppetjes per kamer in beeld; de rest zie je pas als
 *   je de kamer opent.
 */

export const MAX_ZICHTBAAR = 5;
export const CEL = 256;
export const ANKER = { x: 128, y: 244 } as const;
export const KAMER_B = 1536;
export const KAMER_H = 1024;
export const BLENDER_PAD = '/beeld/blender';

export const RIJEN = ['typen', 'lopen', 'staan', 'slapen', 'hand-op', 'vast', 'overleggen', 'stempel', 'koffie', 'bladeren'] as const;
export type Rij = (typeof RIJEN)[number];

export interface Pt { x: number; y: number }

export interface Laag {
    id: string;
    bestand: string;
    bestand_avond: string;
    x: number;
    y: number;
    /** Tekenvolgorde: hoe groter, hoe meer vooraan. Een poppetje met voeten op y > z staat ervoor. */
    z: number;
    /** Ligt deze laag op een voorgrond-meubel, dan staat hier dat meubel. */
    op?: string;
}

export interface Plek extends Pt {
    id: string;
    /** Id van het routepunt waar een poppetje staat om dit voorwerp te gebruiken. */
    sta: string;
    functie: string;
}

export interface KamerBeeld {
    zit: Pt[];
    vloer: Pt[];
    naambord: Pt;
    avond?: string;
    voorgrond?: Laag[] | string;
    lagen?: Laag[];
    looproute?: {
        punten: (Pt & { id: string })[];
        verbindingen: { van: string; naar: string; soort?: 'zitten' }[];
    };
    verboden?: { id: string; punten: Pt[] }[];
    plekken?: Plek[];
    buizenpost?: { in: Pt; knik: Pt; station: Pt; uit: Pt };
    /** Alleen penthouse: voeten van Mathijs achter het grote bureau. */
    baas?: Pt;
}

export type OpdrachtStatus = 'wacht' | 'bezig' | 'klaar' | 'vast' | 'wacht_op_jou';

/**
 * Welke rij een poppetje toont. Alleen de status van zijn opdracht telt.
 * Geen opdracht: koffie (kamer aan) of slapen (kamer uit).
 */
export function rijVoorStatus(status: OpdrachtStatus | null, opts: { lopend?: boolean; kamerUit?: boolean } = {}): Rij {
    if (opts.lopend) return 'lopen';
    switch (status) {
        case 'bezig': return 'typen';
        case 'wacht': return 'bladeren';
        case 'wacht_op_jou': return 'hand-op';
        case 'vast': return 'vast';
        case 'klaar': return 'stempel';
        default: return opts.kamerUit ? 'slapen' : 'koffie';
    }
}

/** Hooguit MAX_ZICHTBAAR poppetjes in beeld: eerst wie iets van jou nodig heeft, dan wie vastzit, dan wie bezig is. */
export function zichtbarePoppen<T extends { status: OpdrachtStatus | null }>(poppen: T[], max = MAX_ZICHTBAAR): T[] {
    const gewicht: Record<string, number> = { wacht_op_jou: 0, vast: 1, bezig: 2, klaar: 3, wacht: 4 };
    return [...poppen]
        .map((p, i) => ({ p, i }))
        .sort((a, b) => (gewicht[a.p.status ?? ''] ?? 5) - (gewicht[b.p.status ?? ''] ?? 5) || a.i - b.i)
        .slice(0, max)
        .map((x) => x.p);
}

const afstand = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * Kortste route over de looproute (Dijkstra op pixelafstand). Een verbinding
 * met soort 'zitten' mag alleen als eerste of laatste stap (naar of van de stoel).
 * Geeft de lijst met punt-id's, of null als er geen route is.
 */
export function kortstePad(k: Pick<KamerBeeld, 'looproute'>, van: string, naar: string): string[] | null {
    const r = k.looproute;
    if (!r) return null;
    const pt = new Map(r.punten.map((p) => [p.id, p]));
    if (!pt.has(van) || !pt.has(naar)) return null;
    const buren = new Map<string, { id: string; zit: boolean }[]>();
    for (const v of r.verbindingen) {
        const zit = v.soort === 'zitten';
        (buren.get(v.van) ?? buren.set(v.van, []).get(v.van)!).push({ id: v.naar, zit });
        (buren.get(v.naar) ?? buren.set(v.naar, []).get(v.naar)!).push({ id: v.van, zit });
    }
    const dist = new Map<string, number>([[van, 0]]);
    const vorige = new Map<string, string>();
    const open = new Set([van]);
    const klaar = new Set<string>();
    while (open.size) {
        let u = '';
        let best = Infinity;
        for (const id of open) {
            const d = dist.get(id)!;
            if (d < best) { best = d; u = id; }
        }
        open.delete(u);
        if (u === naar) break;
        klaar.add(u);
        for (const b of buren.get(u) ?? []) {
            if (klaar.has(b.id)) continue;
            if (b.zit && u !== van && b.id !== naar) continue;
            const nd = best + afstand(pt.get(u)!, pt.get(b.id)!);
            if (nd < (dist.get(b.id) ?? Infinity)) {
                dist.set(b.id, nd);
                vorige.set(b.id, u);
                open.add(b.id);
            }
        }
    }
    if (!dist.has(naar)) return null;
    const pad = [naar];
    while (pad[0] !== van) pad.unshift(vorige.get(pad[0])!);
    return pad;
}

export interface PadStand extends Pt { spiegel: boolean; klaar: boolean }

/** Waar is een poppetje na `px` pixels lopen langs een pad? Spiegel = naar links lopen. */
export function opPad(punten: Pt[], px: number): PadStand {
    if (punten.length === 0) return { x: 0, y: 0, spiegel: false, klaar: true };
    let rest = Math.max(0, px);
    for (let i = 0; i < punten.length - 1; i++) {
        const a = punten[i], b = punten[i + 1];
        const d = afstand(a, b);
        if (rest <= d && d > 0) {
            const t = rest / d;
            return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, spiegel: b.x < a.x, klaar: false };
        }
        rest -= d;
    }
    const n = punten.length;
    const laatst = punten[n - 1];
    const spiegel = n > 1 ? laatst.x < punten[n - 2].x : false;
    return { x: laatst.x, y: laatst.y, spiegel, klaar: true };
}

export function padLengte(punten: Pt[]): number {
    let s = 0;
    for (let i = 0; i < punten.length - 1; i++) s += afstand(punten[i], punten[i + 1]);
    return s;
}

/** Ligt punt p in een (bolle of niet-bolle) veelhoek? */
export function inVeelhoek(p: Pt, poly: Pt[]): boolean {
    let binnen = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const a = poly[i], b = poly[j];
        if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) binnen = !binnen;
    }
    return binnen;
}

/** Voorgronden als lijst (oude JSON had één bestandsnaam). */
export function voorgronden(k: KamerBeeld): Laag[] {
    if (!k.voorgrond) return [];
    if (typeof k.voorgrond === 'string') return [{ id: 'voorgrond', bestand: k.voorgrond, bestand_avond: k.voorgrond, x: 0, y: 0, z: Infinity }];
    return k.voorgrond;
}

export type Tekenstuk =
    | { soort: 'laag'; laag: Laag; z: number }
    | { soort: 'pop'; id: string; z: number };

/**
 * Tekenvolgorde: kamer eerst (niet in de lijst), dan alles op z.
 * Een poppetje krijgt z = y van zijn voeten. Bij gelijke z gaat de laag voor.
 */
export function tekenVolgorde(k: KamerBeeld, poppen: { id: string; y: number }[], lagenAan: Set<string>): Tekenstuk[] {
    const stukken: Tekenstuk[] = [];
    for (const l of voorgronden(k)) stukken.push({ soort: 'laag', laag: l, z: l.z });
    for (const l of k.lagen ?? []) if (lagenAan.has(l.id)) stukken.push({ soort: 'laag', laag: l, z: l.z });
    for (const p of poppen) stukken.push({ soort: 'pop', id: p.id, z: p.y });
    return stukken.sort((a, b) => a.z - b.z || (a.soort === 'pop' ? -1 : 1) - (b.soort === 'pop' ? -1 : 1));
}

/** Punt op de buis: t van 0 (in) tot 1 (station) of terug naar uit. */
export function buisPunt(k: KamerBeeld, richting: 'binnen' | 'buiten', t: number): Pt | null {
    const b = k.buizenpost;
    if (!b) return null;
    const pad = richting === 'binnen' ? [b.in, b.knik, b.station] : [b.station, b.knik, b.uit];
    const lengte = padLengte(pad);
    const s = opPad(pad, Math.min(1, Math.max(0, t)) * lengte);
    return { x: s.x, y: s.y };
}
