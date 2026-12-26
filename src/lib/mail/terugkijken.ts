// Hoe ver kijkt de app terug naar facturen, en welke mail is teruggehaald?

/**
 * Zo lang telt mail als "van nu": het bonnenkistje kijkt altijd minstens zo ver terug, en de leveringen van het kantoor
 * ook (DAGEN in kantoor/dossier/levering.ts). Oude mail wordt pas teruggehaald als hij ouder is dan dit. Zo maakt een
 * factuur van weken terug daar geen nieuwe levering aan.
 */
export const OUD_DAGEN = 45;
const DAG = 86_400_000;

/** Middernacht in Nederland op de eerste van een maand (0 = januari). De klok verspringt nooit op de eerste. */
function eersteVan(jaar: number, maand: number): Date {
    const gok = Date.UTC(jaar, maand, 1);
    const uur = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Amsterdam', hour: '2-digit', hourCycle: 'h23' }).format(gok));
    return new Date(gok - uur * 3_600_000);
}

/**
 * Tot en met de laatste dag van de btw-aangifte (de maand na het kwartaal) telt het hele vorige kwartaal nog mee.
 * Daarna het kwartaal van nu, en altijd minstens OUD_DAGEN.
 */
export function terugkijkVanaf(nu: Date): Date {
    const [jaar, maand] = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Amsterdam', year: 'numeric', month: '2-digit' }).format(nu).split('-').map(Number);
    const eersteMaand = Math.floor((maand - 1) / 3) * 3;
    const kwartaal = eersteVan(jaar, maand - 1 === eersteMaand ? eersteMaand - 3 : eersteMaand);
    return new Date(Math.min(kwartaal.getTime(), nu.getTime() - OUD_DAGEN * DAG));
}

/**
 * Oude mail die pas later is teruggehaald, geen nieuwe. Alles wat op `created_at` naar nieuwe mail zoekt, slaat deze over:
 * anders komt een factuur van oktober in december als nieuw werk op de lijst. Zonder tijden is het gewone mail.
 */
export function isInhaalmail(m: { ontvangen_at?: string | null; created_at?: string | null }): boolean {
    if (!m.ontvangen_at || !m.created_at) return false;
    return Date.parse(m.created_at) - Date.parse(m.ontvangen_at) >= OUD_DAGEN * DAG;
}
