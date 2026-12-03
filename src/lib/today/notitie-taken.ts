/**
 * Notities uit de souschef op Vandaag.
 *
 * Mathijs maakt een notitie in de souschef ("vanavond groothandel bestellen");
 * de Telegram-bel herinnert hem op het moment zelf. Op Vandaag staan dezelfde
 * open notities in de takenlijst, voor het hele team, met een knop Afvinken.
 * Eigen bron 'notitie' en onderwerp notitie:{id}: een notitie valt nooit samen
 * met een melding die toevallig dezelfde woorden gebruikt.
 *
 * Urgentie: moment voorbij = nu, vandaag of zonder moment = vandaag, een
 * latere dag = later. Tijden in Europe/Amsterdam. Puur: de klok komt van buiten.
 */
import type { Taak, TaakUrgentie } from './taken-samenvoegen';

export interface NotitieRij {
    id: string;
    tekst: string;
    herinner_at: string | null;
    /** Wanneer de bel deze notitie heeft gestuurd; null = nog niet. */
    herinnerd_at: string | null;
    bel_fout: string | null;
}

/** Na zoveel minuten zonder bel is er iets mis (de bel loopt elke 5 minuten). */
const BEL_TE_LAAT_MS = 15 * 60_000;

function detail(n: NotitieRij, moment: Date | null, nu: Date): string {
    if (n.bel_fout) return `Telegram-bel werkt niet: ${n.bel_fout}`;
    if (moment && !n.herinnerd_at && nu.getTime() - moment.getTime() > BEL_TE_LAAT_MS) return 'Telegram-bel heeft niet gebeld';
    return '';
}

const TZ = 'Europe/Amsterdam';
const dag = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
const klok = new Intl.DateTimeFormat('nl-NL', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false });
const datum = new Intl.DateTimeFormat('nl-NL', { timeZone: TZ, day: 'numeric', month: 'short' });

function urgentie(moment: Date | null, nu: Date): TaakUrgentie {
    if (!moment) return 'vandaag';
    if (moment.getTime() <= nu.getTime()) return 'nu';
    return dag.format(moment) === dag.format(nu) ? 'vandaag' : 'later';
}

function tijd(moment: Date | null, nu: Date): string {
    if (!moment) return '';
    if (dag.format(moment) === dag.format(nu)) return klok.format(moment);
    return datum.format(moment).replace('.', '');
}

export function notitiesNaarTaken(rijen: readonly NotitieRij[], nu: Date, afvinken?: (id: string) => void): Taak[] {
    return rijen.map((n) => {
        const moment = n.herinner_at ? new Date(n.herinner_at) : null;
        return {
            id: `notitie-${n.id}`,
            urgentie: urgentie(moment, nu),
            tijd: tijd(moment, nu),
            titel: n.tekst,
            detail: detail(n, moment, nu),
            actie: 'Afvinken',
            href: '',
            bron: 'notitie' as const,
            onderwerp: `notitie:${n.id}`,
            opKlik: afvinken ? () => afvinken(n.id) : undefined,
        };
    });
}
