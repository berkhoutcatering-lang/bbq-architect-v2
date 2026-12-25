'use client';

/**
 * Wat nu of vandaag moet: winkel, notities, mail en te late facturen in één
 * lijst. Gedeeld door Vandaag (de eerste vijf) en Mijn lijstje op het kantoor.
 */
import { useEffect, useMemo, useState } from 'react';
import { useSupabase } from '@/lib/useSupabase';
import { bestellingTaken } from './bestelling-taken';
import { notitiesNaarTaken } from './notitie-taken';
import type { Taak } from './taken-samenvoegen';
import { useBestellingSeintje } from './useBestellingSeintje';
import { useOpenNotities } from './useOpenNotities';
import type { Vandaag } from './useVandaag';
import { factuurTaak, mailTaak, prioTaken, staatErAl } from './vandaagBlokken';
import { wegzetTakenNaarTaken } from './wegzet-taken';

/** `inBeeld`: orders die ernaast open op de bestellijst staan; die komen hier niet nog een keer. */
export function useMijnTaken(v: Pick<Vandaag, 'facturen' | 'mail'>, max: number, inBeeld?: ReadonlySet<number>): { taken: Taak[]; meer: number; nu: Date; bezig: boolean; mist: string[] } {
    const [nu, setNu] = useState(() => new Date());
    useEffect(() => {
        const t = window.setInterval(() => setNu(new Date()), 60_000);
        return () => window.clearInterval(t);
    }, []);

    /* Wat er in de winkel apart moet (view winkel_wegzet_taken): elke minuut en
       bij terugkomen in het venster opnieuw, want realtime werkt niet op een view. */
    const wgz = useSupabase<{ id: number }>('winkel_wegzet_taken', [], {
        columns: 'id, order_id, nummer, naam, afhaalmoment, ophalen_binnen_24u, regels',
    });
    const wegzetVerversen = wgz.refetch;
    useEffect(() => {
        const t = window.setInterval(wegzetVerversen, 60_000);
        window.addEventListener('focus', wegzetVerversen);
        return () => { window.clearInterval(t); window.removeEventListener('focus', wegzetVerversen); };
    }, [wegzetVerversen]);
    const seintje = useBestellingSeintje(nu);
    const notities = useOpenNotities();

    const prio = useMemo(() => prioTaken({
        winkel: [...bestellingTaken(seintje.rijen, nu), ...wegzetTakenNaarTaken(wgz.data || [], nu)].filter((t) => !staatErAl(t, inBeeld)),
        notitie: notitiesNaarTaken(notities.rijen, nu, notities.afvinken),
        overig: [v.facturen ? factuurTaak({ aantal: v.facturen.teLaat, cents: v.facturen.teLaatCents }) : null, mailTaak(v.mail)]
            .filter((t): t is Taak => t !== null),
    }, max), [seintje.rijen, wgz.data, notities.rijen, notities.afvinken, v.facturen, v.mail, nu, max, inBeeld]);

    /* Wat niet gelezen kon worden, zodat "er wacht niets" alleen op het scherm komt als dat zeker is. */
    const bezig = wgz.loading || seintje.gelezen === null || notities.gelezen === null;
    const mist = [
        (Boolean(wgz.error) || seintje.gelezen === false) && 'winkel', notities.gelezen === false && 'notities',
        v.mail === null && 'mail', v.facturen === null && 'te late facturen',
    ].filter((x): x is string => Boolean(x));

    return { ...prio, nu, bezig, mist };
}
