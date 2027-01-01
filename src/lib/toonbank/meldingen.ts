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
    /** De melding vóór deze is nooit binnengekomen. */
    gat_voor?: boolean | null;
    resultaat: { controles?: { code: string; melding: string }[]; orders_tekort?: unknown[] } | null;
}

export interface MeldingBundel {
    ids: number[];
    pakjes: number;
    /** Bij zoveel van deze bonnen ontbreekt de melding die ervoor kwam. */
    metGat: number;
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
            ids: samen.map((j) => j.id), pakjes, metGat: samen.filter((j) => j.gat_voor === true).length, van: tijden[0], tot: tijden[tijden.length - 1],
            producten: [...tel].map(([naam, keer]) => ({ naam, keer })).sort((a, b) => b.keer - a.keer || a.naam.localeCompare(b.naam, 'nl')),
        },
        los: rijen.filter((j) => !alleenNietBinnen(j)),
    };
}

/**
 * Wat er zeker is over deze pakjes, en niet meer. De code zegt alleen: op het moment
 * van de verkoop stond dit pakje niet als "in de winkel" in de telling. Waardoor,
 * weet niemand: nooit gescand bij de levering, al afgeboekt of twee keer gescand.
 */
export function bundelTekst(b: Pick<MeldingBundel, 'metGat'>): string {
    const zinnen = ['De verkoop staat erin.', 'Alleen stonden deze pakjes op dat moment niet in de telling van de winkel.',
        'Dat kan komen doordat ze niet zijn ingescand, al waren afgeboekt of twee keer zijn gescand.'];
    if (b.metGat) zinnen.push(b.metGat === 1 ? 'Bij 1 bon ontbreekt de melding die ervoor kwam. Kijk of daar een bon mist.' : `Bij ${b.metGat} bonnen ontbreekt de melding die ervoor kwam. Kijk of daar bonnen missen.`);
    return zinnen.join(' ');
}

/** De lege staat van Te controleren: alleen "alles is verwerkt" als het journaal ook echt gelezen is. */
export function niets(gelezen: boolean): { titel: string; tekst: string } {
    return gelezen ? { titel: 'Niets te controleren', tekst: 'Alles van de Toonbank is verwerkt.' }
        : { titel: 'Nu niet te lezen', tekst: 'Er kan iets te controleren zijn. Ververs de pagina of probeer het straks nog eens.' };
}

/** Hoeveel er te controleren is; `totaal` telt de database, ook als er minder op het scherm staan. */
export function teControlerenZin(opScherm: number, totaal: number | null): string | null {
    const n = Math.max(opScherm, totaal ?? 0);
    if (!n) return null;
    return `${n} ${n === 1 ? 'melding' : 'meldingen'} te controleren.${n > opScherm ? ` De oudste ${opScherm} staan hier; de rest komt zodra deze klaar zijn.` : ''}`;
}
