/**
 * Een vraag die je op het ene scherm stelt en op het andere beantwoord wordt.
 * Alleen in het geheugen van dit tabblad: een foto of vraag komt zo nooit in
 * het adres of in de opslag van de browser terecht.
 */
import type { Bijlage } from '@/app/souschef/_lib/useSouschef';

export interface Vraag { tekst: string; bijlagen?: Bijlage[] }
let wacht: Vraag | null = null;

export function geefVraag(v: Vraag): void { wacht = v; }
/** Eén keer op te halen; daarna is de doos leeg. */
export function pakVraag(): Vraag | null { const v = wacht; wacht = null; return v; }
