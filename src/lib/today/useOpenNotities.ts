'use client';

/**
 * De open notities van de organisatie voor Vandaag (notitie-taken.ts).
 * Elke minuut en bij terugkomen in het venster opnieuw ophalen, zodat een
 * notitie uit de souschef of een afvinkje in Telegram zonder herladen klopt.
 * Ontbreekt de tabel nog (migratie niet gedraaid), dan blijft de lijst leeg.
 */
import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useOrg } from '@/lib/OrgContext';
import type { NotitieRij } from './notitie-taken';
import { vraagNotities } from './vandaagLaden';

/** `start`: de notities die de server bij openen al meestuurde; dan pas na een minuut opnieuw. */
export function useOpenNotities(start: NotitieRij[] | null = null): { rijen: NotitieRij[]; afvinken: (id: string) => void } {
    const { orgId } = useOrg();
    const [rijen, setRijen] = useState<NotitieRij[]>(start ?? []);
    const [kreegStart] = useState(() => start !== null);

    const verversen = useCallback(() => {
        if (!orgId) return;
        void vraagNotities(supabase, orgId).then(setRijen);
    }, [orgId]);

    useEffect(() => {
        if (!kreegStart) verversen();
        const t = window.setInterval(verversen, 60_000);
        window.addEventListener('focus', verversen);
        return () => {
            window.clearInterval(t);
            window.removeEventListener('focus', verversen);
        };
    }, [verversen, kreegStart]);

    const afvinken = useCallback((id: string) => {
        if (!orgId) return;
        setRijen((r) => r.filter((n) => n.id !== id));
        void supabase
            .rpc('notitie_afvinken', { p_org: orgId, p_id: id, p_bron: 'app' })
            .then(() => verversen());
    }, [orgId, verversen]);

    return { rijen, afvinken };
}
