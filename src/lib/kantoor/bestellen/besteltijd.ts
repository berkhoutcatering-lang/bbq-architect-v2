/**
 * Wanneer een bestelling bij een leverancier weg moet: op welke dagen, en voor
 * hoe laat. Staat als korte tekst in leveranciers.order_cutoff ("di do 15:00"),
 * een veld dat er al was en nog leeg is. Wat niet te lezen is, is onbekend: er
 * komt nooit een verzonnen dag of tijd.
 */
import { plusDagen } from '@/lib/today/vandaagBlokken';

/** 1 = maandag … 7 = zondag. */
export interface Besteltijd { dagen: number[]; /** "15:00"; null = geen vaste tijd. */ tijd: string | null }
export interface Sluiting { dag: string; tijd: string | null }

export const DAGKORT = ['ma', 'di', 'wo', 'do', 'vr', 'za', 'zo'] as const;
export const DAGLANG = ['maandag', 'dinsdag', 'woensdag', 'donderdag', 'vrijdag', 'zaterdag', 'zondag'] as const;

const opVolgorde = (dagen: readonly number[]) => [...new Set(dagen)].filter((d) => d >= 1 && d <= 7).sort((a, b) => a - b);
const hoofdletter = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const opsomming = (w: string[]) => (w.length < 2 ? w.join('') : `${w.slice(0, -1).join(', ')} en ${w.at(-1)}`);
const weekdag = (dag: string) => new Date(`${dag}T12:00:00Z`).getUTCDay() || 7;

export function leesBesteltijd(tekst: string | null | undefined): Besteltijd | null {
    const dagen: number[] = [];
    let tijd: string | null = null;
    for (const w of (tekst ?? '').toLowerCase().split(/[\s,;+]+/).filter(Boolean)) {
        const dag = DAGKORT.findIndex((k, i) => w === k || w === DAGLANG[i]);
        const klok = /^(\d{1,2})[:.](\d{2})$/.exec(w);
        if (dag >= 0) dagen.push(dag + 1);
        else if (klok && Number(klok[1]) < 24 && Number(klok[2]) < 60 && !tijd) tijd = `${klok[1].padStart(2, '0')}:${klok[2]}`;
        else if (w !== 'voor' && w !== 'en') return null;
    }
    return dagen.length ? { dagen: opVolgorde(dagen), tijd } : null;
}

export function schrijfBesteltijd(b: Besteltijd | null): string | null {
    const dagen = opVolgorde(b?.dagen ?? []);
    return dagen.length ? [...dagen.map((d) => DAGKORT[d - 1]), ...(b!.tijd ? [b!.tijd] : [])].join(' ') : null;
}

export const besteltijdZin = (b: Besteltijd) => `${hoofdletter(opsomming(opVolgorde(b.dagen).map((d) => DAGLANG[d - 1])))}${b.tijd ? `, voor ${b.tijd}` : ''}`;

/** De eerstvolgende keer dat er besteld moet zijn; `klok` = "11:20". */
export function volgendeSluiting(b: Besteltijd, vandaag: string, klok: string): Sluiting | null {
    for (let n = 0; n <= 7; n++) {
        const dag = plusDagen(vandaag, n);
        if (b.dagen.includes(weekdag(dag)) && (n > 0 || !b.tijd || klok < b.tijd)) return { dag, tijd: b.tijd };
    }
    return null;
}

export function sluitingZin(s: Sluiting, vandaag: string): string {
    const dag = s.dag === vandaag ? 'Vandaag' : s.dag === plusDagen(vandaag, 1) ? 'Morgen' : hoofdletter(DAGLANG[weekdag(s.dag) - 1]);
    return `${dag}${s.tijd ? ` voor ${s.tijd}` : ''} weg`;
}
