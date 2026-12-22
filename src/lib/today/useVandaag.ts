'use client';

/**
 * De gegevens van Vandaag. De vragen zelf staan in vandaagLaden.ts, zodat de
 * server ze bij openen al kan meesturen (`start`). Dan vraagt de browser niet
 * meteen opnieuw, maar pas na vijf minuten of bij terugkomen in het venster.
 */
import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useOrg } from '@/lib/OrgContext';
import { leegVandaag, vraagVandaag, type Vandaag } from './vandaagLaden';

export { PLANNING_DAGEN, type Vandaag } from './vandaagLaden';

export function useVandaag(start: Vandaag | null = null): Vandaag & { verversen: () => void } {
    const { orgId } = useOrg();
    const [v, setV] = useState<Vandaag>(() => start ?? leegVandaag(new Date()));

    const laad = useCallback(() => {
        if (!orgId || !supabase) return;
        vraagVandaag(supabase, orgId, new Date()).then(setV, () => setV((oud) => ({ ...oud, geladen: true })));
    }, [orgId]);

    /* Bij openen (tenzij de server het al meestuurde), elke vijf minuten en bij
       terugkomen in het venster: de kassa loopt de hele dag door. */
    const [kreegStart] = useState(() => !!start?.geladen);
    useEffect(() => {
        if (!kreegStart) laad();
        const t = window.setInterval(laad, 5 * 60_000);
        window.addEventListener('focus', laad);
        return () => { window.clearInterval(t); window.removeEventListener('focus', laad); };
    }, [laad, kreegStart]);

    return { ...v, verversen: laad };
}
