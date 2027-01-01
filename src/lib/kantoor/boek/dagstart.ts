/**
 * Dagstart (BESLUIT-08): wat vraagt jou aandacht, en wat is verder afgehandeld.
 *
 * Eén keuze per dossier op het ochtendlijstje (kantoor_keuzes). De losse
 * deelbesluiten zitten in de map van dat dossier. Zuiver.
 */
import type { BoekStatus, Deelbesluit } from './typen';

export interface DagTaak {
    taakCode: string;
    dossierId: string;
    boekstatus: BoekStatus;
    /** Kort label voor de telling, bijv. "factuur" of "foto". */
    soort: string;
    afgerondOp?: string | null;
}

export interface DagBesluit {
    dossierId: string;
    soort: Deelbesluit;
    open: boolean;
}

export interface Dagstart {
    /** Dossiers met minstens één open deelbesluit: één keuze per dossier. */
    keuzes: { dossierId: string; openBesluiten: Deelbesluit[] }[];
    /** Wat sinds gisteren zonder jou is afgehandeld, per soort. */
    afgehandeld: { soort: string; aantal: number }[];
    /** Wat vastzit of onzeker is uitgevoerd. */
    aandacht: DagTaak[];
}

const KLAAR: BoekStatus[] = ['bevestigd', 'overgeslagen'];

export function dagstart(taken: DagTaak[], besluiten: DagBesluit[], sinds: string): Dagstart {
    const perDossier = new Map<string, Deelbesluit[]>();
    for (const b of besluiten) {
        if (!b.open) continue;
        perDossier.set(b.dossierId, [...(perDossier.get(b.dossierId) ?? []), b.soort]);
    }
    const tel = new Map<string, number>();
    for (const t of taken) {
        if (KLAAR.includes(t.boekstatus) && t.afgerondOp && t.afgerondOp >= sinds) tel.set(t.soort, (tel.get(t.soort) ?? 0) + 1);
    }
    return {
        keuzes: [...perDossier].map(([dossierId, openBesluiten]) => ({ dossierId, openBesluiten })),
        afgehandeld: [...tel].map(([soort, aantal]) => ({ soort, aantal })).sort((a, b) => b.aantal - a.aantal),
        aandacht: taken.filter((t) => t.boekstatus === 'uitvoering_onzeker'),
    };
}

/** "Verder afgehandeld: 6 facturen, 8 foto's" — vaste zin, geen AI. */
export function afgehandeldZin(a: Dagstart['afgehandeld']): string {
    if (!a.length) return 'Verder niets afgehandeld.';
    return `Verder afgehandeld: ${a.map((x) => `${x.aantal} × ${x.soort}`).join(', ')}.`;
}
