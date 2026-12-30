/**
 * De woorden van het kantoor, op één plek. Wat hier niet staat hoort niet op
 * een scherm: geen sleutelnamen, geen foutcodes, geen mailadres als titel. Puur.
 */
import type { Status } from './stand';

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
export const TECHNIEK = /\b[A-Z][A-Z0-9]+_[A-Z0-9_]+\b|\bPGRST\w*|\bE[A-Z]{5,}\b|\b\w*(?:Error|Exception)\b|\bHTTP\b|\bJSON\b|\bundefined\b|\bfetch failed\b|\btime-?out\b|\bcron\b|https?:|[{}]|^\d{3}$/;

/** Elke zin die van het logboek of een werkbon komt, in gewone taal. Wat echt techniek is, staat uitgelegd bij Onderhoud. */
export function gewoon(tekst: string): string {
    for (const [zoek, zin] of VERTAAL) if (zoek.test(tekst)) return zin.replace('$1', zoek.exec(tekst)?.[1] ?? '');
    return TECHNIEK.test(tekst) ? 'Er ging technisch iets mis. De uitleg staat bij Onderhoud.' : tekst;
}
