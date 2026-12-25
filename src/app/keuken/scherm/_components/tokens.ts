/**
 * De kleuren en maten van het wandscherm.
 *
 * Dezelfde kleuren als het thema 'kantoor' (src/lib/themes.ts), hier als vaste
 * waarden: dit scherm hangt aan de wand en volgt niet het thema dat iemand op
 * zijn eigen telefoon of pc kiest.
 *
 * De ondergrond is bijna zwart omdat dit ding vierentwintig uur per dag aan
 * staat. Een wit vlak van 1920 × 1080 is in een werkruimte een lamp.
 */

export const K = {
    /** De wand. */
    zwart: '#12110f',
    /** De statusbalk, een tint dieper. */
    balk: '#0c0b09',
    /** Een vlak dat iets draagt. */
    vlak: '#1e1b17',
    /** Wat hij nu moet weten. */
    wit: '#f9f1e2',
    /** Wat kan schuiven. */
    stof: '#a99d8a',
    /** Nog verder naar achter. */
    stofDiep: '#7d7362',
    /** Nu, en de vrije ruimte. */
    goud: '#eab750',
    goudLicht: '#f3cf7e',
    /** Letters op goud. */
    opGoud: '#231704',
    /** Echt gemeten, dus zeker. */
    groen: '#a9cf78',
    /** Herplant, maar haalbaar. */
    waarschuwing: '#f0935a',
    /** Niet haalbaar, of het scherm klopt niet. */
    alarm: '#bf3a26',
    grijs: '#3f3527',
    lijn: '#3f3527',
    lijnSterk: '#645239',
} as const;

/* De app laadt Outfit, DM Sans en IBM Plex Mono al via next/font (zie
   src/app/layout.tsx) en zet ze als CSS-variabelen. Die hergebruiken we —
   de families opnieuw bij naam noemen zou ze een tweede keer laten laden,
   of erger: stil terugvallen op een systeemletter. */
export const LETTER = {
    display: 'var(--font-display)',
    tekst: 'var(--font-sans)',
    cijfer: 'var(--font-mono)',
} as const;

/** Het etiket bij elke duur. Nooit weglaten — dat is de kern van het ontwerp. */
export const BRON_LABEL: Record<string, string> = {
    geschat: 'GESCHAT',
    monitor: 'MONITOR',
    gemeten: 'GEMETEN',
    handmatig: 'HANDMATIG',
    verwacht: 'VERWACHT',
};

/** Alleen `gemeten` krijgt kleur; de rest blijft bewust ingetogen. */
export function bronKleur(bron: string): string {
    return bron === 'gemeten' ? K.groen : K.stof;
}

export function bronRand(bron: string): string {
    return bron === 'gemeten' ? 'rgba(169,207,120,.45)' : K.lijnSterk;
}

/** De kop boven NU: het antwoord op "ben ik bezig of ben ik vrij". */
export function aandachtKop(aandacht: string, wachtNog: string | null): string {
    switch (aandacht) {
        case 'actief':
            return 'JE BENT BEZIG';
        case 'passief_gebonden':
            return 'JE BENT VRIJ · BLIJF IN DE BUURT';
        case 'passief_bewaakt':
            return 'BLIJF ERBIJ';
        default:
            return wachtNog ? `JE BENT VRIJ · ${wachtNog.toUpperCase()}` : 'JE BENT VRIJ';
    }
}
