/**
 * Het agentenboek: typen, statussen en deelbesluiten (bron: docs/kantoor/agentenboek.json).
 *
 * Zuiver: geen database. De 14 statussen van het boek worden vertaald naar de
 * 5 lampjes van het hotel (OpdrachtStatus), zodat het bord blijft werken.
 */
import type { OpdrachtStatus } from '../hotel/opdrachten';

/** C software · A AI-voorstel · H mens nodig · G na akkoord. */
export type TaakType = 'C' | 'A' | 'H' | 'G';

export const TAAK_TYPEN: Record<TaakType, { naam: string; magMuteren: boolean }> = {
    C: { naam: 'Software', magMuteren: false },
    A: { naam: 'AI-voorstel', magMuteren: false },
    H: { naam: 'Mens nodig', magMuteren: false },
    G: { naam: 'Na akkoord', magMuteren: true },
};

export const BOEK_STATUSSEN = [
    'wacht_op_bron',
    'gereed',
    'bezig',
    'mens_nodig',
    'controle_nodig',
    'akkoord_nodig',
    'goedgekeurd',
    'uitvoering_onzeker',
    'uitgevoerd',
    'bevestigd',
    'teruggestuurd',
    'afgewezen',
    'verouderd',
    'overgeslagen',
] as const;

export type BoekStatus = (typeof BOEK_STATUSSEN)[number];

/** Vaste vertaling van boekstatus naar lampje in het hotel. */
export const LAMPJE: Record<BoekStatus, OpdrachtStatus> = {
    wacht_op_bron: 'wacht',
    gereed: 'wacht',
    bezig: 'bezig',
    mens_nodig: 'wacht_op_jou',
    controle_nodig: 'bezig',
    akkoord_nodig: 'wacht_op_jou',
    goedgekeurd: 'wacht',
    uitvoering_onzeker: 'vast',
    uitgevoerd: 'bezig',
    bevestigd: 'klaar',
    teruggestuurd: 'wacht',
    afgewezen: 'klaar',
    verouderd: 'wacht',
    overgeslagen: 'klaar',
};

export const lampjeVan = (s: BoekStatus): OpdrachtStatus => LAMPJE[s];

/** De zeven deelbesluiten per leveringsdossier. Elk geldt voor één versie. */
export const DEELBESLUITEN = [
    'archief',
    'ontvangst_boeken',
    'nalevering_of_credit',
    'prijs',
    'kassaversie',
    'foto',
    'webkaart',
] as const;

export type Deelbesluit = (typeof DEELBESLUITEN)[number];

/** Een taakcode uit het boek, zoals ONTV-07. */
export const TAAKCODE = /^[A-Z]{2,10}-\d{2}$/;
