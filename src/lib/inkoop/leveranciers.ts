/**
 * Eén leverancier, één naam. Op bonnen heet dezelfde leverancier soms net anders ("Proefhandel B.V.",
 * "Proefhandel"), en soms leest de bon je eigen bedrijfsnaam als leverancier. Dit trekt dat gelijk bij het
 * laden, alleen voor de cijfers. In de database verandert niets.
 *
 * Alleen wat op schrijfwijze na hetzelfde is hoort bij elkaar. Twee namen die op elkaar lijken blijven apart.
 */
import type { Bon } from './bonregels';

const RECHTSVORM = new Set(['bv', 'nv', 'vof', 'cv', 'inc', 'ltd', 'limited', 'llc', 'pbc', 'gmbh', 'bvba']);
/* Alleen het woord dat ook als "&" geschreven wordt. Een lidwoord hoort bij de naam: "Slagerij De Proef" is een ander dan "Slagerij Proef". */
const LOS = new Set(['en', 'and']);

/** Twee sleutels per naam: de letters achter elkaar, en de woorden op alfabet ("Slagerij / Proef" = "Proef (Slagerij)"). */
export function naamSleutels(naam: string | null | undefined): string[] {
    const woorden = (naam ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f'’`]/g, '')
        .replace(/\b([a-z])\.\s?(?=[a-z]\b)/g, '$1').split(/[^a-z0-9]+/).filter((w) => w && !RECHTSVORM.has(w) && !LOS.has(w));
    if (!woorden.length) return [];
    return [...new Set([woorden.join(''), [...woorden].sort().join('')])];
}

export interface Gelijk { bonnen: Bon[]; leveranciers: Map<number, string>; /** Het nummer waar deze leverancier in de cijfers onder valt. */ nummer: (id: number | null) => number | null; /** Bonnen met je eigen naam als leverancier. */ eigenNaam: number }

/** `eigen`: de namen van je eigen bedrijf, uit je instellingen. */
export function trekGelijk(bonnen: Bon[], leveranciers: Map<number, string>, eigen: readonly (string | null | undefined)[]): Gelijk {
    const vanJezelf = new Set(eigen.flatMap(naamSleutels));
    const isEigen = (naam: string | null | undefined) => naamSleutels(naam).some((s) => vanJezelf.has(s));

    /* Laagste nummer eerst: dat is de kaart waar de rest onder valt. */
    const kaartBij = new Map<string, number>(), nummers = new Map<number, number>();
    for (const [id, naam] of [...leveranciers].sort((a, b) => a[0] - b[0])) {
        const s = naamSleutels(naam), al = s.map((x) => kaartBij.get(x)).find((x) => x !== undefined) ?? id;
        nummers.set(id, al);
        for (const x of s) if (!kaartBij.has(x)) kaartBij.set(x, al);
    }
    const nummer = (id: number | null) => (id === null ? null : nummers.get(id) ?? id);

    /* Zonder kaart: de schrijfwijze van de oudste bon. */
    const naamBij = new Map<string, string>();
    let eigenNaam = 0;
    const uit = [...bonnen].sort((a, b) => a.id - b.id).map((b): Bon => {
        if (b.leverancier_id !== null && !isEigen(leveranciers.get(b.leverancier_id))) return { ...b, leverancier_id: nummer(b.leverancier_id) };
        if (isEigen(b.winkel) || b.winkel === null && b.leverancier_id !== null) { eigenNaam++; return { ...b, leverancier_id: null, winkel: null }; }
        const s = naamSleutels(b.winkel);
        const kaart = s.map((x) => kaartBij.get(x)).find((x) => x !== undefined) ?? null;
        if (kaart !== null) return { ...b, leverancier_id: kaart };
        const winkel = s.map((x) => naamBij.get(x)).find((x) => x !== undefined) ?? b.winkel;
        for (const x of s) if (winkel && !naamBij.has(x)) naamBij.set(x, winkel);
        return { ...b, leverancier_id: null, winkel };
    });
    return { bonnen: uit, leveranciers, nummer, eigenNaam };
}

/** De naam vóór het apenstaartje, als die lang genoeg is om een bedrijfsnaam te zijn: "proef.catering@…". */
export function naamUitMail(email: string | null | undefined): string | null {
    const voor = (email ?? '').split('@')[0].replace(/[^a-z0-9]/gi, '');
    return voor.length >= 10 ? voor : null;
}
