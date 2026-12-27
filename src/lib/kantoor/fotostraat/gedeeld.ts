/** Wat server en scherm van de fotostraat delen. Geen database, geen beeldbewerking. */
import type { Bewerkstanden, Kader, Productsoort } from './standen';

/** Boven deze grens weigert de opslag het bestand. */
export const MAX_BYTES = 50 * 1024 * 1024;
/**
 * Vanaf hier waarschuwt het scherm. Gemeten op 26 december 2026: 544 van de 1024 MB
 * gratis opslag was in gebruik, dus er was toen 480 MB over voor alles samen.
 */
export const RUIMTE_WAARSCHUWING = 350 * 1024 * 1024;

/** Zo vaak mag de Fotokijker naar één foto kijken. */
export const MAX_POGINGEN = 2;

export interface Productkeuze { id: string; naam: string; type: string | null; voorraad: number | null; prijsCents: number | null }
export type Keuze = 'na' | 'voor' | 'geen';

/** Wat er bij een foto in `kantoor_concepten.inhoud` staat. */
export interface FotoInhoud {
    fotoId: string;
    product: { id: string; naam: string };
    soort: Productsoort;
    /** Welke versie Mathijs koos; leeg zolang hij nog niet koos of beide afkeurde. */
    keuze: 'na' | 'voor' | null;
    paden: { origineel: string; heic: string | null; na: string; voorKlein: string; naKlein: string };
    maat: { b: number; h: number };
    standen: Bewerkstanden;
    ms: number;
    /** Alle bestanden van deze foto samen. */
    bytes: number;
    /** Wat de Fotokijker en de Beeldkeurder deden; ontbreekt zolang ze niet keken. */
    ai?: { pogingen: number; kostenCents: number; goedgekeurd: boolean; oordeel: string | null; reden: string | null; advies: string | null };
    /** Waar het product op de bewerkte foto staat, voor het uitsnijden later. */
    product_kader?: Kader;
    /** Maten waar het hele product in past. */
    geschikt?: string[];
}
export interface Fotoregel {
    id: string;
    status: 'concept' | 'goedgekeurd' | 'afgekeurd';
    keuze: 'na' | 'voor' | null;
    product: { id: string; naam: string };
    maat: { b: number; h: number };
    opmerkingen: string[];
    gemaakt: string;
    voorUrl: string | null;
    naUrl: string | null;
    ai: FotoInhoud['ai'] | null;
    geschikt: string[];
}
export interface Uploadplek { pad: string; token: string }
export interface Start { fotoId: string; dag: string; bucket: string; jpeg: Uploadplek; heic: Uploadplek | null }

export const isHeic = (f: { name: string; type: string }) => /^image\/hei[cf]/i.test(f.type) || /\.(heic|heif)$/i.test(f.name);
