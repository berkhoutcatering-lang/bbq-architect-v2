/**
 * Kleine rekenhulpen voor het Kerst-overzicht in blokken.
 */
import type { DagTotaal } from './kerstTellen';

const DAG = 86_400_000;

/** De eerste afhaaldag vanaf vandaag (JJJJ-MM-DD) met bestellingen, en over hoeveel dagen. */
export function volgendeAfhaaldag(dagen: DagTotaal[], vandaagIso: string): { dag: string; over: number } | null {
    const d = [...dagen].sort((a, b) => a.dag.localeCompare(b.dag)).find((x) => x.orders > 0 && x.dag.slice(0, 10) >= vandaagIso);
    if (!d) return null;
    const over = Math.round((Date.parse(`${d.dag.slice(0, 10)}T12:00:00Z`) - Date.parse(`${vandaagIso}T12:00:00Z`)) / DAG);
    return { dag: d.dag, over };
}

const meer = (n: number, een: string, veel: string) => `${n} ${n === 1 ? een : veel}`;

/** Proeverijen en flessen van een dag in één regel; alleen wat er is. */
export function extraRegel(d: DagTotaal): string {
    return [
        d.bier ? meer(d.bier, 'bierproeverij', 'bierproeverijen') : '',
        d.wijn ? meer(d.wijn, 'wijnproeverij', 'wijnproeverijen') : '',
        d.cremant ? meer(d.cremant, 'fles crémant', 'flessen crémant') : '',
        d.champagne ? meer(d.champagne, 'fles champagne', 'flessen champagne') : '',
    ].filter(Boolean).join(' · ');
}
