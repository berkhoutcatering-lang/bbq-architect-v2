'use client';

/** De btw-regel op de voordeur. Kijkt alleen in de maand na het kwartaal of hij al vastgezet is; daarbuiten vraagt hij niets. */
import { useEffect, useMemo, useState } from 'react';
import { useOrg } from '@/lib/OrgContext';
import { supabase } from '@/lib/supabase';
import type { HalTaak } from '@/lib/kantoor/voordeur';
import { btwKwartaal, btwTaak } from './btw';

export function useBtwTaak(vandaag: string): { taak: HalTaak | null; klaar: boolean; fout: boolean } {
    const { orgId } = useOrg();
    const [vast, setVast] = useState<{ voor: string; vastgezet: boolean; fout: boolean } | null>(null);
    const taak = useMemo(() => btwTaak(vandaag, false), [vandaag]);
    const voor = taak && orgId ? `${orgId}:${taak.id}` : null;
    useEffect(() => {
        if (!voor || !orgId || !supabase) return;
        const sb = supabase, { year, quarter } = btwKwartaal(vandaag);
        let weg = false;
        const kijk = () => void sb.from('btw_aangiftes').select('id').eq('organization_id', orgId).eq('jaar', year).eq('kwartaal', quarter).maybeSingle()
            .then(({ data, error }) => { if (!weg) setVast({ voor, vastgezet: !!data, fout: !!error }); }, () => { if (!weg) setVast({ voor, vastgezet: false, fout: true }); });
        kijk();
        window.addEventListener('focus', kijk);
        return () => { weg = true; window.removeEventListener('focus', kijk); };
    }, [voor, orgId, vandaag]);
    const stand = vast?.voor === voor ? vast : null;
    /* Niet te lezen: dan staat de regel er wel. Een keer te veel kijken is beter dan de datum missen. */
    return { taak: stand && !stand.vastgezet ? taak : null, klaar: !taak || stand !== null, fout: stand?.fout ?? false };
}
