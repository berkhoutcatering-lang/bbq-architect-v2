import type { CSSProperties } from 'react';
import { waarBenIk, type RuimteId } from '@/lib/kantoor/ruimtes';

/** Pagina's van het kantoor zelf, en de mail: die liggen niet in een kamer maar horen wel bij het gebouw. */
const EIGEN: Record<string, RuimteId> = { '/kantoor/planning': 'planning', '/kantoor/week': 'planning', '/kantoor/randzaken': 'penthouse', '/kantoor/schermen': 'penthouse', '/mailbox': 'penthouse' };

/**
 * De tekening van de kamer waar dit scherm in hoort, als attributen voor de kop.
 * De tekening is alleen te zien in de kantoorstijl (werkblad.css); een ander
 * thema haalt hem ook niet op. Detailschermen (met een weg terug) krijgen hem niet.
 */
export function kamerdecor(pathname: string | null | undefined): { 'data-kamer'?: RuimteId; style?: CSSProperties } {
    const id = pathname ? EIGEN[pathname] ?? waarBenIk(pathname)?.ruimte.id : undefined;
    return id ? { 'data-kamer': id, style: { ['--kamer' as string]: `url(/beeld/voordeur/${id}.webp)` } } : {};
}
