/**
 * Te controleren: gelijke meldingen bundelen. Zuiver: krijgt meldingen, geeft
 * groepen. Alleen bonnen waar NIETS anders aan de hand is dan een pakje dat
 * niet was binnengemeld gaan samen; staat er nog iets anders op, dan blijft
 * de bon apart staan.
 */
export const BUNDEL_CODE = 'prijscode_niet_binnen';
/** Vanaf zoveel bonnen wordt het één kaart. */
const BUNDEL_VANAF = 3;

export interface MeldingRij {
    id: number;
    soort: string;
    verwerk_status: string;
    fout_code: string | null;
    ontvangen_at: string;
    resultaat: { controles?: { code: string; melding: string }[]; orders_tekort?: unknown[] } | null;
}

export interface MeldingBundel {
    ids: number[];
    pakjes: number;
    van: string;
    tot: string;
    producten: { naam: string; keer: number }[];
}

export function alleenNietBinnen(j: Pick<MeldingRij, 'soort' | 'verwerk_status' | 'fout_code' | 'resultaat'>): boolean {
    const c = j.resultaat?.controles ?? [];
    return j.soort === 'bon' && j.verwerk_status === 'conflict' && j.fout_code === BUNDEL_CODE
        && c.length > 0 && c.every((x) => x.code === BUNDEL_CODE) && !j.resultaat?.orders_tekort?.length;
}

/** De productnaam uit "Regel 1: pakje 21… (naam) is verkocht, …"; de naam mag zelf haakjes hebben. */
const naamUit = (melding: string): string | null => /pakje \S+ \((.*)\) is verkocht/.exec(melding)?.[1]?.trim() || null;

export function bundelMeldingen<T extends MeldingRij>(rijen: readonly T[]): { bundel: MeldingBundel | null; los: T[] } {
    const samen = rijen.filter(alleenNietBinnen);
    if (samen.length < BUNDEL_VANAF) return { bundel: null, los: [...rijen] };
    const tel = new Map<string, number>();
    let pakjes = 0;
    for (const c of samen.flatMap((j) => j.resultaat!.controles!)) {
        pakjes++;
        const naam = naamUit(c.melding) ?? 'Naam onbekend';
        tel.set(naam, (tel.get(naam) ?? 0) + 1);
    }
    const tijden = samen.map((j) => j.ontvangen_at).sort();
    return {
        bundel: {
            ids: samen.map((j) => j.id), pakjes, van: tijden[0], tot: tijden[tijden.length - 1],
            producten: [...tel].map(([naam, keer]) => ({ naam, keer })).sort((a, b) => b.keer - a.keer || a.naam.localeCompare(b.naam, 'nl')),
        },
        los: rijen.filter((j) => !alleenNietBinnen(j)),
    };
}
