/**
 * Content — het paspoort zoals de makers het lezen (testformaat).
 *
 * Het echte paspoort ontwerpt chat 4 (Product). Tot dat er is, lezen de
 * makers van Content dit vaste formaat. Elk vakje heeft een status: leeg,
 * concept of klaar. Een maker gebruikt alleen vakjes die klaar zijn; mist er
 * een verplicht vakje, dan slaat hij dat bier over en meldt welk vakje.
 * Nooit gokken.
 */

export type VakStatus = 'leeg' | 'concept' | 'klaar';

export interface Vak<T> {
    waarde: T | null;
    status: VakStatus;
    /** Bronlink (brouwer, Elings, jouw foto). */
    bron?: string | null;
}

export const SMAAK_ASSEN = ['bitter', 'fruitig', 'zuur', 'geroosterd', 'zoet', 'kruidig'] as const;
export type SmaakAs = (typeof SMAAK_ASSEN)[number];
/** 0 tot en met 5 per as: de stippen op het kaartje. */
export type Smaakprofiel = Record<SmaakAs, number>;

export interface Foto {
    /** Pad in Supabase Storage, of een lokaal pad in een test. */
    pad: string;
    breedte?: number;
    hoogte?: number;
}

export interface ContentPaspoort {
    /** winkel_producten.id als het product al bestaat, anders een eigen sleutel. */
    id: string;
    naam: Vak<string>;
    brouwerij: Vak<string>;
    /** Landcode zoals op de railkaartjes: NL, BE, US, SCO … */
    land: Vak<string>;
    stijl: Vak<string>;
    alcoholPct: Vak<number>;
    inhoudCl: Vak<number>;
    verpakking: Vak<'blik' | 'fles'>;
    /** Winkelprijs per stuk incl. btw, zonder statiegeld. */
    prijsCents: Vak<number>;
    statiegeldCents: Vak<number>;
    btwPct: Vak<number>;
    smaak: Vak<Smaakprofiel>;
    /** Korte smaaktekst van de Smaakschrijver. */
    smaaktekst: Vak<string>;
    /** Over de brouwer, hooguit drie regels op het kaartje. */
    verhaal: Vak<string>;
    sinds: Vak<number>;
    /** Eén combinatie met eigen vlees. */
    combinatie: Vak<string>;
    /** Het Hop & Bites-cijfer; alleen klaar als jij het hebt vastgezet. */
    cijfer: Vak<number>;
    foto: Vak<Foto>;
}

export type VakNaam = Exclude<keyof ContentPaspoort, 'id'>;

/** Wat elke maker minstens klaar nodig heeft. De rest gebruikt hij als het klaar is. */
export const NODIG: Record<'kaartje' | 'kassa' | 'site' | 'bierkaart' | 'quiz' | 'post', VakNaam[]> = {
    kaartje: ['naam', 'brouwerij', 'land', 'stijl', 'prijsCents', 'smaak'],
    kassa: ['naam', 'brouwerij', 'prijsCents', 'btwPct', 'statiegeldCents', 'foto'],
    site: ['naam', 'brouwerij', 'stijl', 'alcoholPct', 'inhoudCl', 'smaaktekst', 'combinatie', 'foto'],
    bierkaart: ['naam', 'brouwerij', 'stijl', 'smaak', 'smaaktekst', 'cijfer'],
    quiz: ['naam', 'brouwerij', 'stijl', 'alcoholPct'],
    post: ['naam', 'brouwerij', 'stijl', 'smaaktekst', 'foto'],
};

export type Maker = keyof typeof NODIG;

/** De verplichte vakjes die nog niet klaar zijn. Leeg = de maker mag aan de slag. */
export function ontbreekt(p: ContentPaspoort, maker: Maker): VakNaam[] {
    return NODIG[maker].filter((v) => p[v].status !== 'klaar' || p[v].waarde === null);
}

/** De waarde van een vakje, alleen als het klaar is. Concept telt niet mee. */
export function klaar<T>(v: Vak<T>): T | null {
    return v.status === 'klaar' ? v.waarde : null;
}

/** Slug voor de site: kleine letters, cijfers en streepjes. */
export function maakSlug(...delen: string[]): string {
    return delen
        .join(' ')
        .toLowerCase()
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .replace(/['’]/g, '')
        .replace(/&/g, ' en ')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
}

export const euro = (cents: number) => (cents / 100).toFixed(2).replace('.', ',');
