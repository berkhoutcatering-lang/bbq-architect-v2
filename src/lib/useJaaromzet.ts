'use client';

import { useCallback, useEffect, useState } from 'react';
import type { KassaRegel } from '@/lib/financeAnalytics';
import type { Jaaromzet } from '@/lib/jaaromzet';

/** Wat `/api/financien/omzet` teruggeeft: de kassa en webshop per maand, en het totaal met de facturen erbij. */
export interface JaarOmzet { jaar: number; verkoop: KassaRegel[]; omzet: Jaaromzet }

export async function haalJaaromzet(jaar: number): Promise<JaarOmzet> {
    const r = await fetch(`/api/financien/omzet?jaar=${jaar}`);
    if (!r.ok) throw new Error(`omzet ${jaar}: ${r.status}`);
    return r.json();
}

/**
 * De omzet van een jaar. `begin` is wat de server al meegaf, dan staat hij er meteen.
 * Zolang `data` leeg is, is de omzet onbekend: toon dan een streepje, geen nul.
 */
export function useJaaromzet(jaar: number, begin?: JaarOmzet | null) {
    const [gehaald, setGehaald] = useState<Record<number, JaarOmzet | 'fout'>>(begin ? { [begin.jaar]: begin } : {});
    const hier = gehaald[jaar];
    useEffect(() => {
        if (hier) return;
        let weg = false;
        haalJaaromzet(jaar).then(
            (d) => { if (!weg) setGehaald((g) => ({ ...g, [jaar]: d })); },
            (e) => { console.error('[jaaromzet]', e); if (!weg) setGehaald((g) => ({ ...g, [jaar]: 'fout' })); },
        );
        return () => { weg = true; };
    }, [jaar, hier]);
    const opnieuw = useCallback(() => setGehaald(({ [jaar]: _oud, ...rest }) => rest), [jaar]);
    return { data: hier && hier !== 'fout' ? hier : null, fout: hier === 'fout', laden: !hier, opnieuw };
}
