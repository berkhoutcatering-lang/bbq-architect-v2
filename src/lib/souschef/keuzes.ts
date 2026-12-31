// "charcuterie 8" → "Staat in het systeem als Charcuterie, € 8,25 per persoon. Is het deze?"
// Puur, ook voor de browser. De AI en de woorden op het briefje stellen voor; Mathijs kiest.
import type { ArtikelInfo, BestelVoorstel } from './bestelling';
import { formatEur } from '@/lib/format';

type Regel = BestelVoorstel['regels'][number];

export interface KeuzeOptie { slug: string; naam: string; /** "€ 8,25 per persoon" */ prijs: string; /** Per stuk of per kilo, voor het bedrag eronder. */ centen: number; perKg: boolean; minimum: number }
export interface Keuze { /** Plek in velden.regels. */ regel: number; tekst: string; opties: KeuzeOptie[] }
/** Per regel de gekozen slug, of null: geen van deze, dus op maat. */
export type Gekozen = Record<number, string | null>;

const MAX_OPTIES = 3;
/** Vanaf hier lijkt een artikel genoeg op wat er staat. */
const DREMPEL = 0.5;
/** "2 entrecotes" is niet 2 × 100 gram: zo'n prijs past niet bij een aantal. */
const PER_GEWICHT = /^per (\d+ )?(gram|kilo)/i;
const VULWOORDEN = new Set(['met', 'van', 'voor', 'een', 'het', 'per', 'personen', 'persoon', 'pers', 'stuks', 'stuk', 'gram', 'kilo', 'zonder']);

const woorden = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^a-z]+/).filter((w) => w.length > 2 && !VULWOORDEN.has(w));

/** Hoeveel letters verschillen, met een grens: verder tellen heeft geen zin. */
function afstand(a: string, b: string, max: number): number {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    let vorige = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
        const rij = [i];
        for (let j = 1; j <= b.length; j++) rij[j] = Math.min(rij[j - 1] + 1, vorige[j] + 1, vorige[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        vorige = rij;
    }
    return vorige[b.length];
}

/**
 * "charcutterie" is charcuterie, "slavinken" is slavink, en "kipfilet" kan scharrelkipfilet zijn: in een samenstelling
 * zegt het laatste stuk wat het is. Andersom niet: een rookworst is geen gewone worst en een kerstkalkoen geen Kerst-Box.
 */
function zelfdeWoord(briefje: string, artikel: string): boolean {
    const [a, b] = [briefje, artikel];
    if (a === b) return true;
    const kort = Math.min(a.length, b.length);
    if (kort < 5) return false;
    if (b.endsWith(a)) return true;
    if ((a.startsWith(b) || b.startsWith(a)) && Math.abs(a.length - b.length) <= 3) return true;
    const max = kort >= 9 ? 2 : 1;
    return afstand(a, b, max) <= max;
}

function lijkt(tekst: string, naam: string): number {
    const t = woorden(tekst), n = woorden(naam);
    if (!t.length || !n.length) return 0;
    const raakT = t.filter((w) => n.some((x) => zelfdeWoord(w, x))).length;
    const raakN = n.filter((w) => t.some((x) => zelfdeWoord(x, w))).length;
    return (raakT + raakN) / (t.length + n.length);
}

const prijsVan = (a: ArtikelInfo, kg: boolean) => (kg ? a.kiloprijs_cents : a.prijs_cents);

/** Een regel waar nog geen product en geen prijs bij staat. */
function openRegel(r: Regel): { tekst: string; kg: boolean; lijktOp: string[] } | null {
    if (r.soort === 'op-maat') return r.stukCenten == null ? { tekst: r.naam, kg: false, lijktOp: r.lijktOp } : null;
    return r.slug ? null : { tekst: r.omschrijving, kg: r.soort === 'gewicht', lijktOp: r.lijktOp };
}

/** Hooguit drie producten uit het systeem per open regel, het best passende eerst. Alleen wat aan staat en een prijs heeft. */
export function keuzesVoor(regels: readonly Regel[], artikelen: readonly ArtikelInfo[]): Keuze[] {
    return regels.flatMap((r, regel): Keuze[] => {
        const open = openRegel(r);
        if (!open) return [];
        const mag = artikelen.filter((a) => a.actief && (a.verkoop_per === 'kg') === open.kg && prijsVan(a, open.kg) != null && !(PER_GEWICHT.test(a.eenheid ?? '') && !open.kg));
        const opWoorden = mag.map((a) => ({ a, punten: lijkt(open.tekst, a.naam) })).filter((x) => x.punten >= DREMPEL)
            .sort((x, y) => y.punten - x.punten || x.a.naam.length - y.a.naam.length || x.a.naam.localeCompare(y.a.naam, 'nl')).map((x) => x.a);
        const vanAi = open.lijktOp.flatMap((slug) => mag.find((a) => a.slug === slug) ?? []);
        const uniek = [...new Map([...vanAi, ...opWoorden].map((a) => [a.slug, a])).values()].slice(0, MAX_OPTIES);
        if (!uniek.length) return [];
        return [{ regel, tekst: open.tekst, opties: uniek.map((a) => {
            const centen = prijsVan(a, open.kg)!;
            return { slug: a.slug, naam: a.naam, centen, perKg: open.kg, minimum: a.minimum, prijs: `${formatEur(centen / 100).replace(/\s/g, ' ')} ${open.kg ? 'per kilo' : a.eenheid || 'per stuk'}` };
        }) }];
    });
}

/** Zijn keuzes in de regels zetten. "Geen van deze" laat de regel op maat. De prijs komt later uit de database, nooit hieruit. */
export function pasKeuzesToe<R extends { soort?: string }>(regels: readonly R[], gekozen: Gekozen): R[] {
    return regels.map((r, i) => {
        const slug = gekozen[i];
        if (!slug) return r;
        if (r.soort !== 'op-maat') return { ...r, slug };
        const m = r as unknown as { naam: string; aantal: number; toelichting?: string };
        return { soort: 'stuk', slug, omschrijving: m.naam, aantal: m.aantal, toelichting: m.toelichting ?? '' } as unknown as R;
    });
}
