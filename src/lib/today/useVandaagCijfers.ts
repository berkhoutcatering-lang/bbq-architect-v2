'use client';

import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { mailTelling, toonbankOmzet, webshopOmzet, type MailTelling, type Omzet } from './vandaagCijfers';

export interface VandaagCijfers { webshop: Omzet | null; toonbank: Omzet | null; mail: MailTelling | null; geladen: boolean }

/**
 * Webshop (30 dagen), toonbank (7 dagen) en open mail per map voor de blokken op Vandaag.
 * Elke bron los: lukt er één niet (geen mail gekoppeld, tabel ontbreekt), dan blijft dat blok leeg.
 */
export function useVandaagCijfers(): VandaagCijfers {
    const [c, setC] = useState<VandaagCijfers>({ webshop: null, toonbank: null, mail: null, geladen: false });

    useEffect(() => {
        let weg = false;
        const nu = new Date();
        /* Ruimer dan 30 dagen op aanmaakdatum: een bestelling kan later betaald zijn. */
        const sinds = (dagen: number) => new Date(nu.getTime() - dagen * 86_400_000).toISOString();
        Promise.all([
            supabase.from('winkel_orders').select('status, totaal_cents, betaald_at, created_at').eq('status', 'betaald').gte('created_at', sinds(60)).limit(2000),
            supabase.from('toonbank_bonnen').select('status, omzet_incl_cents, gebeurd_at').eq('status', 'afgerond').gte('gebeurd_at', sinds(7)).limit(5000),
            supabase.from('mail_berichten').select('map').in('status', ['open', 'bezig']).limit(5000),
        ]).then(([w, t, m]) => {
            if (weg) return;
            setC({
                webshop: w.error ? null : webshopOmzet(w.data, nu),
                toonbank: t.error ? null : toonbankOmzet(t.data, nu),
                mail: m.error ? null : mailTelling(m.data),
                geladen: true,
            });
        }, () => { if (!weg) setC((v) => ({ ...v, geladen: true })); });
        return () => { weg = true; };
    }, []);

    return c;
}
