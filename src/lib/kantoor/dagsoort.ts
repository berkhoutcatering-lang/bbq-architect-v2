/**
 * De week van Mathijs: dinsdag tot en met zaterdag is er winkel en alleen
 * tijd voor wat niet kan wachten. Zondag zijn de randzaken aan de beurt,
 * maandag de randzaken en de week die komt.
 */
import { plusDagen } from '@/lib/today/vandaagBlokken';

export type Dagsoort = 'werk' | 'zondag' | 'maandag';

/** `dag` = 2026-12-25; om twaalf uur 's middags, zodat de tijdzone nooit een dag verschuift. */
const weekdag = (dag: string) => new Date(`${dag}T12:00:00Z`).getUTCDay();

export function soortDag(dag: string): Dagsoort {
    const d = weekdag(dag);
    return d === 0 ? 'zondag' : d === 1 ? 'maandag' : 'werk';
}

/** De eerstvolgende winkeldag; op een winkeldag is dat de dag zelf. */
export function volgendeWerkdag(dag: string): string {
    let d = dag;
    while (soortDag(d) !== 'werk') d = plusDagen(d, 1);
    return d;
}

/** De zaterdag waarmee de week van deze dag eindigt; op zondag de zaterdag erna. */
export const eindeVanWeek = (dag: string) => plusDagen(dag, 6 - weekdag(dag));
