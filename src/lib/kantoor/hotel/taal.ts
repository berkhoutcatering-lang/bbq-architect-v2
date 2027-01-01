/**
 * De woorden van het kantoor, op één plek. Wat hier niet staat hoort niet op
 * een scherm: geen sleutelnamen, geen foutcodes, geen mailadres als titel. Puur.
 */
import type { Status } from './stand';

/** In plaats van "alles klaar" of "rustig", als dat niet te zeggen is. */
export const NIET_ALLES = 'Niet alles was te lezen', STAAT_STIL = 'Staat deels stil';

export const STATUS_WOORD: Record<Status, string> = {
    bezig: 'Aan het werk', klaar: 'Klaar', vast: 'Loopt vast', wacht_op_jou: 'Wacht op jou', proef: 'Oefende mee', vrij: 'Rustig',
};

const MAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/;
export const heeftMail = (tekst: string): boolean => MAIL.test(tekst);

/** Een titel begint nooit met een mailadres: is er geen naam, dan zeggen we dat. */
export const alsTitel = (tekst: string): string => tekst.replace(new RegExp(MAIL, 'g'), (_, plek: number) => (plek === 0 ? 'Onbekende afzender' : 'onbekende afzender'));

const VERTAAL: [RegExp, string][] = [
    [/VAPID/i, 'Meldingen naar je telefoon staan uit. Aanzetten kan in de instellingen van Vercel.'],
    [/^Nog nooit gelopen/, 'Is nog nooit gestart.'],
    [/^Nog geen logregel/, 'Heeft nog niet gedraaid.'],
    [/^De laatste run mislukte/, 'De laatste keer ging het mis.'],
    [/^Eén geplande run gemist/, 'Is één keer niet gestart.'],
    [/^(\d+) geplande runs gemist/, 'Is $1 keer niet gestart.'],
    [/^3 of meer geplande runs gemist/, 'Is 3 keer of vaker niet gestart.'],
    [/^Laatste run gelukt/, 'De laatste keer ging het goed.'],
    [/^Niet afgemeld$/, 'Begonnen, maar niet afgemaakt.'],
];
/* Sleutelnamen, foutcodes en stukken code. */
export const TECHNIEK = /\b[A-Z]{2,}(?:_[A-Z]{2,})+\b|\bPGRST\w*|\bE(?:CONN[A-Z]+|TIMEDOUT|NOTFOUND|AI_AGAIN|PIPE|ACCES|NOENT|HOSTUNREACH|NETUNREACH)\b|\b[A-Z]\w*(?:Error|Exception)\b|^Error\b|\bError:|\bHTTP\b|\bJSON\b|\bundefined\b|\bfetch failed\b|\btime-?out\b|\bcron\b|https?:|[{}]|^\d{3}$/;

/** Een reden of fout uit het logboek of van een werkbon, in gewone taal. Nooit voor een naam of factuurnummer: die kunnen op een code lijken. Wat echt techniek is, staat uitgelegd bij Onderhoud. */
export function gewoon(tekst: string): string {
    for (const [zoek, zin] of VERTAAL) if (zoek.test(tekst)) return zin.replace('$1', zoek.exec(tekst)?.[1] ?? '');
    return TECHNIEK.test(tekst) ? 'Er ging technisch iets mis. De uitleg staat bij Onderhoud.' : tekst;
}
