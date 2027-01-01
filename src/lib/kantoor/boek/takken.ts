/**
 * Welke tak mag door? (boek: routeringsregel "variant")
 *
 * Een herkende variant mag parallel naar foto, bierkenner, prijs, kassa en
 * webshop. Een telverschil blokkeert alleen het boeken van de ontvangst.
 * Zuiver: dezelfde stand geeft altijd hetzelfde antwoord.
 */
import type { BoekStatus } from './typen';

export type Tak = 'ontvangst' | 'foto' | 'bier' | 'prijs' | 'kassa' | 'web';

export interface LeveringStand {
    /** Variant herkend en bevestigd (ART-05). */
    variantBevestigd: boolean;
    /** Aantal op de factuur. */
    gefactureerd: number;
    /** Geteld door een medewerker, null als nog niet geteld. */
    geteld: number | null;
    /** Hertelling gedaan bij verschil (VERSCHIL-02). */
    hergeteld: boolean;
    /** Goedgekeurd beeld van exact deze verpakking. */
    beeldGoedgekeurd: boolean;
    /** Kanaal eist beeld voor online publicatie. */
    webEistBeeld: boolean;
}

export function takken(s: LeveringStand): Record<Tak, BoekStatus> {
    if (!s.variantBevestigd) {
        return { ontvangst: 'mens_nodig', foto: 'wacht_op_bron', bier: 'wacht_op_bron', prijs: 'wacht_op_bron', kassa: 'wacht_op_bron', web: 'wacht_op_bron' };
    }
    let ontvangst: BoekStatus;
    if (s.geteld === null) ontvangst = 'mens_nodig';
    else if (s.geteld !== s.gefactureerd && !s.hergeteld) ontvangst = 'mens_nodig';
    else ontvangst = 'akkoord_nodig';

    return {
        ontvangst,
        foto: s.beeldGoedgekeurd ? 'overgeslagen' : 'gereed',
        bier: 'gereed',
        prijs: 'gereed',
        kassa: 'gereed',
        web: s.webEistBeeld && !s.beeldGoedgekeurd ? 'wacht_op_bron' : 'gereed',
    };
}

/** Kan deze tak nu werk doen (niet wachten op een bron of een mens)? */
export const draaitDoor = (s: BoekStatus) => s === 'gereed' || s === 'bezig' || s === 'overgeslagen';
