/**
 * Tijd op het servicescherm. Een klok zonder datum zegt niets: een klus van vorige maand stond "op schema".
 * En zonder ingevulde starttijd wordt er niets uitgerekend, ook niet met een standaardtijd.
 */
import { amsterdamDag, amsterdamKlok } from '@/lib/today/vandaagBlokken';
import type { Course, ServiceEvent } from '../_types/service';

type Klus = Pick<ServiceEvent, 'dag' | 'startTime' | 'startBekend'>;
type Gang = Pick<Course, 'serveTime'>;

const naarMin = (hhmm: string) => { const [u, m] = hhmm.split(':').map(Number); return u * 60 + m; };
const NACHT = 6 * 60; // een klus die na middernacht doorloopt hoort nog bij gisteren

/** Hoeveel dagen de klus nog weg is; negatief = geweest, null = geen datum. */
export function dagenTotKlus({ dag }: Klus, nu: Date): number | null {
    if (!dag) return null;
    return Math.round((Date.parse(dag) - Date.parse(amsterdamDag(nu))) / 86_400_000);
}

/** Is het nu de dag (of de nacht erna) van deze klus? */
export function isKlusdag(klus: Klus, nu: Date): boolean {
    const dagen = dagenTotKlus(klus, nu);
    return dagen === 0 || (dagen === -1 && naarMin(amsterdamKlok(nu)) < NACHT);
}

/** Geplande tijd van een gang, "18:30". Null = geen starttijd ingevuld. */
export function gangKlok({ startTime, startBekend }: Klus, gang: Gang): string | null {
    if (startBekend === false) return null;
    const m = (naarMin(startTime) + (gang.serveTime || 0)) % 1440;
    return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

/** Minuten tot een gang; negatief = te laat. Null = niet te zeggen: andere dag, of geen starttijd. */
export function minutenTotGang(klus: Klus, gang: Gang, nu: Date): number | null {
    if (klus.startBekend === false || !isKlusdag(klus, nu)) return null;
    return dagenTotKlus(klus, nu)! * 1440 + naarMin(klus.startTime) + (gang.serveTime || 0) - naarMin(amsterdamKlok(nu));
}

/** "over 25 min", "over 3 u 5 min" of "nu". */
export function aftellen(min: number): string {
    if (min <= 0) return 'nu';
    if (min < 60) return `over ${min} min`;
    return `over ${Math.floor(min / 60)} u${min % 60 ? ` ${min % 60} min` : ''}`;
}

export interface SchemaStand { toon: 'ok' | 'warn' | 'info'; tekst: string }

/** Het label naast de klok. */
export function schemaStand(klus: Klus, gang: Pick<Course, 'serveTime' | 'status'>, nu: Date): SchemaStand {
    const dagen = dagenTotKlus(klus, nu);
    if (dagen === null) return { toon: 'info', tekst: 'Geen datum' };
    if (!isKlusdag(klus, nu)) {
        if (dagen === 1) return { toon: 'info', tekst: 'Morgen' };
        if (dagen > 1) return { toon: 'info', tekst: `Over ${dagen} dagen` };
        const jaar = klus.dag!.slice(0, 4) !== amsterdamDag(nu).slice(0, 4);
        return { toon: 'info', tekst: `Was ${new Date(klus.dag!).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', ...(jaar ? { year: 'numeric' } : {}), timeZone: 'UTC' })}` };
    }
    const min = minutenTotGang(klus, gang, nu);
    if (min === null) return { toon: 'warn', tekst: 'Geen starttijd' };
    if ((gang.status === 'queued' || gang.status === 'active') && min < -5) return { toon: 'warn', tekst: `+${-min} min achter` };
    return { toon: 'ok', tekst: 'Op schema' };
}
