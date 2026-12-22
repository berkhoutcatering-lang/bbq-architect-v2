/**
 * Vaste instructie V-G: uitvoeren na akkoord. Zuiver: de bestemming komt van buiten.
 *
 * Voor PRIJS-07, KASSA-07, WEB-05 en FOTO-07. Een akkoord geldt voor precies
 * één actie, één bestemming en één versie. Dezelfde sleutel gebeurt één keer.
 * Geen antwoord: eerst teruglezen, nooit blind herhalen. Teruglezen doet een
 * andere rol (leesTerug).
 *
 * De schaduwstand komt uit modusVan (poortwachterServer), de enige plek
 * daarvoor. In schaduw wordt er niets geschreven.
 */
import { modusVan, type Modus } from '../poortwachterServer';

export interface Akkoord { besluitId: string; actie: string; bestemming: string; versie: number; door: 'mathijs' }

export interface Uitvoeropdracht<W> { sleutel: string; actie: string; bestemming: string; versie: number; wijziging: W }

export interface Bewijs<S> { sleutel: string; besluitId: string; versie: number; voor: S; na: S }

/** Waar het landt: het prijsboek, de catalogus, de site, het fotoarchief. */
export interface Bestemming<W, S> {
    /** Is deze sleutel hier al uitgevoerd? */
    zoek(sleutel: string): Bewijs<S> | null;
    lees(): S;
    /** Geeft het bewijs, of null als er geen antwoord kwam. */
    schrijf(o: Uitvoeropdracht<W>, besluitId: string): Bewijs<S> | null;
}

export type Uitvoeruitslag<S> =
    | { status: 'uitgevoerd'; bewijs: Bewijs<S>; bestond: boolean }
    | { status: 'uitvoering_onzeker'; reden: string }
    | { status: 'verouderd'; reden: string }
    | { status: 'akkoord_nodig'; reden: string }
    | { status: 'schaduw'; zou: string };

export function voerUit<W, S>(
    o: Uitvoeropdracht<W>, akkoord: Akkoord | null, plek: Bestemming<W, S>, stand: { modi: Map<string, Modus>; soort: string },
): Uitvoeruitslag<S> {
    if (!akkoord || akkoord.door !== 'mathijs') return { status: 'akkoord_nodig', reden: 'er is geen akkoord van Mathijs' };
    if (akkoord.actie !== o.actie || akkoord.bestemming !== o.bestemming) return { status: 'akkoord_nodig', reden: `het akkoord is voor ${akkoord.actie} op ${akkoord.bestemming}` };
    if (akkoord.versie !== o.versie) return { status: 'verouderd', reden: `akkoord op versie ${akkoord.versie}, het voorstel is nu versie ${o.versie}` };
    const er = plek.zoek(o.sleutel);
    if (er) return { status: 'uitgevoerd', bewijs: er, bestond: true };
    if (modusVan(stand.modi, stand.soort) !== 'echt') return { status: 'schaduw', zou: `${o.actie} op ${o.bestemming}, versie ${o.versie}` };
    const bewijs = plek.schrijf(o, akkoord.besluitId);
    return bewijs ? { status: 'uitgevoerd', bewijs, bestond: false } : { status: 'uitvoering_onzeker', reden: 'geen antwoord van de bestemming: eerst teruglezen' };
}

/** Een andere rol leest terug op de bestemming zelf, niet uit het bewijs van de uitvoerder. */
export function leesTerug<W, S>(sleutel: string, plek: Bestemming<W, S>, klopt: (stand: S) => boolean): { status: 'bevestigd'; bewijs: Bewijs<S> } | { status: 'goedgekeurd'; reden: string } | { status: 'herstel'; reden: string } {
    const er = plek.zoek(sleutel);
    if (!er) return { status: 'goedgekeurd', reden: 'niet gebeurd: mag opnieuw, met dezelfde sleutel' };
    return klopt(plek.lees()) ? { status: 'bevestigd', bewijs: er } : { status: 'herstel', reden: 'op de bestemming staat iets anders dan goedgekeurd' };
}
