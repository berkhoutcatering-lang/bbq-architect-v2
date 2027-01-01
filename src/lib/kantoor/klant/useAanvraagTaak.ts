'use client';

/** Hoeveel aanvragen nog geen antwoord kregen, voor de voordeur. Dezelfde telling als in de kamer Klant. Alleen lezen. */
import { useEffect, useState } from 'react';
import { useOrg } from '@/lib/OrgContext';
import { supabase } from '@/lib/supabase';
import { useBewaard } from '@/lib/useBewaard';
import type { HalTaak } from '@/lib/kantoor/voordeur';
import { AANVRAAGMAIL_KOLOMMEN, LEADS_VANAF_DAGEN, LEAD_KOLOMMEN, aanvraagTaak, type AanvraagMail, type LeadRij } from './aanvragen';

export function useAanvraagTaak(vandaag: string): { taak: HalTaak | null; klaar: boolean; fout: boolean } {
    const { orgId } = useOrg();
    const voor = orgId ? `${orgId}:${vandaag}` : null;
    const { begin, vers, mislukt } = useBewaard<HalTaak | null>('aanvraagtaak');
    const [stand, setStand] = useState<{ voor: string; taak: HalTaak | null; fout: boolean } | null>(begin && voor ? { voor, taak: begin.waarde, fout: false } : null);
    useEffect(() => {
        if (!voor || !orgId || !supabase) return;
        const sb = supabase;
        let weg = false;
        const kijk = async () => {
            const [leads, mails] = await Promise.all([
                sb.from('leads').select(LEAD_KOLOMMEN).eq('organization_id', orgId).gte('created_at', new Date(Date.now() - LEADS_VANAF_DAGEN * 86_400_000).toISOString()).order('created_at', { ascending: false }).limit(1_000),
                sb.from('mail_berichten').select(AANVRAAGMAIL_KOLOMMEN).eq('organization_id', orgId).eq('map', 'aanvragen').order('ontvangen_at', { ascending: false }).limit(1_000),
            ]);
            if (weg) return;
            /* Zonder Gmail-koppeling is de mail leeg; dat is geen fout. */
            const fout = !!leads.error || !!mails.error;
            const taak = fout ? null : aanvraagTaak((leads.data ?? []) as unknown as LeadRij[], (mails.data ?? []) as unknown as AanvraagMail[], vandaag);
            if (fout) mislukt(); else vers(taak);
            setStand((oud) => (fout && oud?.voor === voor ? { ...oud, fout } : { voor, fout, taak }));
        };
        const start = () => { void kijk().catch(() => { mislukt(); if (!weg) setStand((oud) => (oud?.voor === voor ? { ...oud, fout: true } : { voor, taak: null, fout: true })); }); };
        start();
        window.addEventListener('focus', start);
        return () => { weg = true; window.removeEventListener('focus', start); };
    }, [voor, orgId, vandaag, vers, mislukt]);
    const nu = stand?.voor === voor ? stand : null;
    return { taak: nu?.taak ?? null, klaar: nu !== null, fout: nu?.fout ?? false };
}
