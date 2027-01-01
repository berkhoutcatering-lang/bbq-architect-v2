'use client';

/**
 * De zelf ingevoerde bestellingen van de komende week, en die van de website zonder prijs, voor het seintje op
 * Vandaag (bestelling-taken.ts). Een gerichte vraag — alleen deze orders, met
 * hun regels in het venster — in plaats van alle orders te laden. Ontbreekt de
 * kolom nog (migratie niet gedraaid), dan blijft de lijst leeg.
 */
import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useBewaard } from '@/lib/useBewaard';
import { BRONNEN } from '@/lib/winkel/handmatig';
import { seintjeVenster, type ZelfIngevoerdeRij } from './bestelling-taken';

/** `gelezen`: null = nog bezig, false = het lukte niet. */
export function useBestellingSeintje(nu: Date): { rijen: ZelfIngevoerdeRij[]; gelezen: boolean | null } {
    const { begin, vers, mislukt } = useBewaard<ZelfIngevoerdeRij[]>('seintje');
    const [rijen, setRijen] = useState<ZelfIngevoerdeRij[]>(begin?.waarde ?? []);
    const [gelezen, setGelezen] = useState<boolean | null>(begin ? true : null);
    const { van, tot } = seintjeVenster(nu);

    useEffect(() => {
        let levend = true;
        /* Een scherm blijft hele dagen open: wat opgehaald is moet er vanzelf af. */
        const vraag = () => supabase
            .from('winkel_orders')
            .select('id, nummer, contact_naam, bron, wensen, opmerking, rest_betaald_at, winkel_order_regels!inner(naam, aantal, klaar_op, prijs_volgt, opgehaald_at, toelichting)')
            .eq('status', 'betaald')
            .gte('winkel_order_regels.klaar_op', van)
            .lte('winkel_order_regels.klaar_op', tot)
            .limit(200);
        /* Van de website alleen wat nog een prijs moet krijgen (een artikel dat niet gekoppeld was). */
        const lees = () => void Promise.all([
            vraag().in('bron', [...BRONNEN]),
            vraag().eq('bron', 'website').eq('winkel_order_regels.prijs_volgt', true),
        ]).then(([zelf, site]) => {
            if (!levend) return;
            const fout = zelf.error ?? site.error;
            if (fout) mislukt();
            else {
                const nieuw = [...(zelf.data ?? []), ...(site.data ?? [])] as unknown as ZelfIngevoerdeRij[];
                setRijen(nieuw);
                vers(nieuw);
            }
            setGelezen(!fout);
        });
        lees();
        const t = window.setInterval(lees, 5 * 60_000);
        window.addEventListener('focus', lees);
        return () => { levend = false; window.clearInterval(t); window.removeEventListener('focus', lees); };
    }, [van, tot, vers, mislukt]);

    return { rijen, gelezen };
}
