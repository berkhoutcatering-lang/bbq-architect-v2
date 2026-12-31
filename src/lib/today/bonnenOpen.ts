/**
 * Welke bonnen moeten nog nagekeken worden? Dezelfde regel als het nakijkscherm van de
 * boekhouding (bonnenNakijken.isOpen). `processed_at` zegt niets: die wordt nergens gevuld.
 */
import { isOpen, nakijkBon, type BonRijRuw } from '@/lib/bonnenNakijken';

export type BonStand = Pick<BonRijRuw, 'id' | 'datum' | 'rgs_code' | 'ai_classify_status' | 'voorbelasting_bevestigd'>;
/** Alleen wat de regel nodig heeft: dit wordt voor elke bon gelezen. */
export const BON_STAND_KOLOMMEN = 'id, datum, rgs_code, ai_classify_status, voorbelasting_bevestigd';
/** Daar kijkt een beheerder ze na. */
export const NAKIJK_HREF = '/geld/boekhouder/nakijken';

const REST = { winkel: null, totaal_bedrag: null, netto_bedrag: null, btw_laag_bedrag: null, btw_hoog_bedrag: null, zakelijk_pct: null, leverancier_id: null, file_path: null, locked_at: null, updated_at: null };
export const bonOpen = (b: BonStand): boolean => isOpen(nakijkBon({ ...REST, ...b }));
export const telBonnenOpen = (bonnen: readonly BonStand[]): number => bonnen.filter(bonOpen).length;
