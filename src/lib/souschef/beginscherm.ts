/**
 * De souschef als eigen app op het beginscherm van de telefoon.
 *
 * Elke situatie vraagt iets anders. Android kan het met één tik, een iPhone alleen via de deelknop
 * van de browser, en wie in de BBQ Architect-app zelf zit heeft geen deelknop: die moet eerst naar
 * de gewone browser. Dit bestand beslist welke uitleg past; het scherm toont hem.
 */

/** De souschef-pagina met de uitleg meteen open. */
export const BEGINSCHERM_PAD = '/souschef?beginscherm=1';

const START_SLEUTEL = 'ba_start_pad';

export type BeginschermWijze = 'staat-er-al' | 'direct' | 'iphone' | 'andere-browser' | 'browsermenu';

export interface BeginschermStand {
    /** De pagina draait als app, zonder adresbalk. */
    standalone: boolean;
    /** De eerste pagina van dit bezoek; null als dat niet te achterhalen is. */
    startPad: string | null;
    ios: boolean;
    /** De browser heeft zelf aangeboden om te installeren (Android, Chrome op de computer). */
    prompt: boolean;
}

const isSouschefPad = (pad: string) => /^\/souschef(?:[/?#]|$)/.test(pad);

/**
 * Mag de balk "Installeer BBQ Architect" hier? Niet bij de souschef: die heeft zijn eigen knop. En niet bij het
 * uitpakken: daar bedekt hij de knop Klaar met tellen, en wie alleen telt heeft de app niet nodig.
 */
export const magInstallatiebalk = (pad: string | null | undefined): boolean => !pad?.startsWith('/souschef') && !/^\/m\/uitpakken(?:\/|$)/.test(pad ?? '');

export function beginschermWijze(o: BeginschermStand): BeginschermWijze {
    if (o.standalone) {
        /* Begon dit bezoek op de souschef, dan is het zijn eigen icoon. Anders is het de BBQ Architect-app. */
        return o.startPad && isSouschefPad(o.startPad) ? 'staat-er-al' : 'andere-browser';
    }
    if (o.prompt) return 'direct';
    return o.ios ? 'iphone' : 'browsermenu';
}

interface Kluis { getItem(k: string): string | null; setItem(k: string, v: string): void }

/** De eerste pagina van dit bezoek. De eerste aanroep legt hem vast; daarna blijft hij staan. */
export function startPad(kluis: Kluis | null, pad: string): string | null {
    if (!kluis) return null;
    try {
        const oud = kluis.getItem(START_SLEUTEL);
        if (oud) return oud;
        kluis.setItem(START_SLEUTEL, pad);
        return pad;
    } catch {
        return null;
    }
}

/** Opent de souschef in Safari vanuit een app op de iPhone. `origin` is bijvoorbeeld https://voorbeeld.nl. */
export function safariLink(origin: string): string {
    return `x-safari-${origin}${BEGINSCHERM_PAD}`;
}
