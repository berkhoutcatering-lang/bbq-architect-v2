'use client';

/**
 * De zelf ingevoerde bestellingen van de komende week, voor het seintje op
 * Vandaag (bestelling-taken.ts). Een gerichte vraag — alleen deze orders, met
 * hun regels in het venster — in plaats van alle orders te laden. Ontbreekt de
 * kolom nog (migratie niet gedraaid), dan blijft de lijst leeg.
 */
import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { seintjeVenster, type ZelfIngevoerdeRij } from './bestelling-taken';
import { vraagSeintje } from './vandaagLaden';

/** `start`: wat de server bij openen al meestuurde, voor het venster van dat moment. */
export function useBestellingSeintje(nu: Date, start: { rijen: ZelfIngevoerdeRij[]; nu: string } | null = null): ZelfIngevoerdeRij[] {
    const [rijen, setRijen] = useState<ZelfIngevoerdeRij[]>(start?.rijen ?? []);
    const { van, tot } = seintjeVenster(nu);
    const [startVenster] = useState(() => (start ? seintjeVenster(new Date(start.nu)) : null));

    useEffect(() => {
        /* Zelfde venster als waar de server al naar vroeg: niet nog eens. */
        if (startVenster && startVenster.van === van && startVenster.tot === tot) return;
        let levend = true;
        void vraagSeintje(supabase, nu).then((r) => { if (levend) setRijen(r); });
        return () => { levend = false; };
        // eslint-disable-next-line react-hooks/exhaustive-deps -- alleen opnieuw als het venster verschuift
    }, [van, tot, startVenster]);

    return rijen;
}
