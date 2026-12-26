import type { KassaRegel } from '@/lib/financeAnalytics';
import type { KassabonPerFactuur } from '@/lib/factuurBijKassabon';
import type { Jaaromzet } from '@/lib/jaaromzet';

/** Wat `/api/financien/omzet` teruggeeft: de kassa en webshop per maand, welke facturen daar al in zitten, en het totaal met de facturen erbij. */
export interface JaarOmzet { jaar: number; verkoop: KassaRegel[]; kassabonnen: KassabonPerFactuur; omzet: Jaaromzet }

/** In de browser: de omzet van een jaar. Faalt als de kassa niet helemaal te lezen is. */
export async function haalJaaromzet(jaar: number): Promise<JaarOmzet> {
    const r = await fetch(`/api/financien/omzet?jaar=${jaar}`);
    if (!r.ok) throw new Error(`omzet ${jaar}: ${r.status}`);
    return r.json();
}
