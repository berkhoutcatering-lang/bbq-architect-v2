/**
 * Waar staat welk poppetje in een getekende kamer (zuiver, klein: gaat mee naar
 * de telefoon). Wie er staat, rekent bezetting.ts op de server uit.
 */
import { rijVoorStatus, type OpdrachtStatus, type Pt, type Rij } from './blender';

/** De kamers die getekend in de app staan, van boven naar beneden zoals in het gebouw. */
export const HOTEL_KAMERS = [
    'penthouse', 'secretariaat', 'factuur-prijs', 'ontvangst', 'bierkenner', 'studio', 'etalage', 'keuken', 'bestellen',
    'cijfers', 'beeld', 'klant', 'ideeen', 'bibliotheek', 'lobby', 'onderhoud',
] as const;
export type HotelKamer = (typeof HOTEL_KAMERS)[number];
export const isHotelKamer = (slug: string): slug is HotelKamer => (HOTEL_KAMERS as readonly string[]).includes(slug);

// ---------- waar staat wie ----------
export interface AppKamer {
    zit: Pt[];
    naambord: Pt;
    looproute: { punten: (Pt & { id: string })[]; verbindingen: { van: string; naar: string; soort?: 'zitten' }[] };
    plekken: (Pt & { id: string; sta: string; functie: string })[];
    buizenpost?: { in: Pt; knik: Pt; station: Pt; uit: Pt };
    baas?: Pt;
    stukken: { id: string; soort: 'voorgrond' | 'laag'; x: number; y: number; z: number; blad: [number, number, number, number] }[];
}

export interface Plaats extends Pt { id: string; punt: string; rij: Rij }

/** Zo dicht mogen twee staande poppetjes niet bij elkaar: anders zie je er maar een. */
const RUIM = 125;

/**
 * Een plek per poppetje. Bezig zit aan een bureau (er zijn er twee; een derde
 * staat bij zijn voorwerp, en een mens staat altijd: die werkt met zijn handen). Wacht op jou staat vooraan. De rest staat bij het
 * voorwerp dat bij zijn rol hoort, of op een vrij punt.
 */
export function plaatsen(k: AppKamer, poppen: { id: string; rol: string; soort: string; status: OpdrachtStatus }[]): Plaats[] {
    const punt = new Map(k.looproute.punten.map((p) => [p.id, p]));
    const vrijeStoelen = ['zit_1', 'zit_2'].filter((z) => punt.has(z));
    const bezet: Pt[] = [];
    const uit: Plaats[] = [];
    const vrij = (p: Pt) => bezet.every((b) => Math.abs(b.x - p.x) >= RUIM || Math.abs(b.y - p.y) >= 190);
    for (const p of poppen) {
        if (p.id === 'mathijs' && k.baas) {
            uit.push({ id: p.id, punt: 'baas', x: k.baas.x, y: k.baas.y, rij: 'typen' });
            continue;
        }
        const stoel = p.status === 'bezig' && p.soort !== 'mens' ? vrijeStoelen.shift() : undefined;
        if (stoel) {
            const q = punt.get(stoel)!;
            bezet.push(q);
            uit.push({ id: p.id, punt: stoel, x: q.x, y: q.y, rij: 'typen' });
            continue;
        }
        const eigen = k.plekken.find((x) => x.functie.includes(p.rol))?.sta;
        const voor = ['voor_m', 'voor_r', 'voor_l', 'midden'];
        const rest = k.looproute.punten.map((x) => x.id).filter((id) => !id.startsWith('zit') && !id.startsWith('zij') && id !== 'ingang');
        const lijst = p.status === 'wacht_op_jou' ? [...voor, ...rest] : [...(eigen ? [eigen] : []), ...rest.filter((id) => id.startsWith('sta_')), ...rest];
        const id = lijst.find((x) => punt.has(x) && !x.startsWith('zit') && vrij(punt.get(x)!)) ?? 'voor_m';
        const q = punt.get(id) ?? k.looproute.punten[0];
        bezet.push(q);
        uit.push({ id: p.id, punt: id, x: q.x, y: q.y, rij: p.status === 'bezig' || p.soort === 'post' ? 'staan' : rijVoorStatus(p.status) });
    }
    return uit;
}

/** Avond van 18:00 tot 07:00, Nederlandse tijd (besluit Mathijs, 22 december 2026). */
export function isAvond(nu: Date): boolean {
    const u = Number(new Intl.DateTimeFormat('nl-NL', { timeZone: 'Europe/Amsterdam', hour: '2-digit', hourCycle: 'h23' }).format(nu));
    return u >= 18 || u < 7;
}
