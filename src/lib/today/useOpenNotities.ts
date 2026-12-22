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

/** `gelezen`: null = nog bezig, false = het lukte niet. */
export function useOpenNotities(): { rijen: NotitieRij[]; gelezen: boolean | null; afvinken: (id: string) => void } {
    const { orgId } = useOrg();
    const [rijen, setRijen] = useState<NotitieRij[]>([]);
    const [gelezen, setGelezen] = useState<boolean | null>(null);

    const verversen = useCallback(() => {
        if (!orgId) return;
        void supabase
            .from('notities')
            .select('id, tekst, herinner_at, herinnerd_at, bel_fout')
            .eq('organization_id', orgId)
            .eq('status', 'open')
            .order('herinner_at', { ascending: true, nullsFirst: false })
            .limit(100)
            .then(({ data, error }) => { setRijen(error ? [] : ((data ?? []) as NotitieRij[])); setGelezen(!error); });
    }, [orgId]);

    useEffect(() => {
        verversen();
        const t = window.setInterval(verversen, 60_000);
        window.addEventListener('focus', verversen);
        return () => {
            window.clearInterval(t);
            window.removeEventListener('focus', verversen);
        };
    }, [verversen]);

    const afvinken = useCallback((id: string) => {
        if (!orgId) return;
        setRijen((r) => r.filter((n) => n.id !== id));
        void supabase
            .rpc('notitie_afvinken', { p_org: orgId, p_id: id, p_bron: 'app' })
            .then(() => verversen());
    }, [orgId, verversen]);

    return { rijen, gelezen, afvinken };
}
