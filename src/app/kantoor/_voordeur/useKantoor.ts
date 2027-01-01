'use client';

/**
 * Alles waar het gebouw op draait, met de echte gegevens. Het beginscherm en
 * /kantoor gebruiken allebei deze ene haak; daardoor zegt een kamer op beide
 * schermen altijd hetzelfde. Alleen lezen, behalve iets afvinken.
 */
import { useMemo, useState } from 'react';
import { useToast } from '@/components/Toast';
import { soortDag } from '@/lib/kantoor/dagsoort';
import { cellen } from '@/lib/kantoor/gebouw';
import type { HotelStand } from '@/lib/kantoor/hotel/stand';
import { besteltaken } from '@/lib/kantoor/voordeur';
import { bereik, bouwPlanning, type PlanningRegel } from '@/lib/planning/planning';
import { usePlanning } from '@/lib/planning/usePlanning';
import { useVandaag } from '@/lib/today/useVandaag';
import { amsterdamDag } from '@/lib/today/vandaagBlokken';
import { useOnderdelen } from '@/lib/useOnderdelen';
import { rondeKlaar, zetKlusKlaar } from '../week/actions';
import { useHal } from './useHal';

export function useKantoor(begin?: HotelStand) {
    const { opties } = useOnderdelen();
    const v = useVandaag();
    const hal = useHal(v, begin);
    const vandaag = amsterdamDag(hal.klokNu), soort = soortDag(vandaag);
    const toast = useToast();
    const [beurt, setBeurt] = useState(0);
    const week = usePlanning(bereik('week', vandaag), beurt);
    const planning = useMemo(() => (week ? bouwPlanning(week.rijen, week.bereik, true) : null), [week]);
    const na = (werk: Promise<{ data: unknown } | { error: string }>) => {
        void werk.then((uit) => { if ('error' in uit) toast(uit.error, 'error'); setBeurt((n) => n + 1); }).catch(() => toast('Dat lukte niet. Kijk of je internet hebt.', 'error'));
    };
    const nu = hal.nu && week ? [...besteltaken(planning?.find((d) => d.dag === vandaag), (r) => na(rondeKlaar(r.ronde!))), ...hal.nu] : null;
    return {
        alvast: hal.nu ?? hal.alvast, v, hal, opties, vandaag, soort, week, planning, nu, rand: hal.rand,
        mist: [...new Set([...hal.mist, ...(week?.mist ?? [])])],
        cellen: cellen({ soort, vandaag, nu, rand: hal.rand, kamers: hal.kamers, planning, aiVandaagEur: hal.aiVandaagEur }, opties),
        klusKlaar: (r: PlanningRegel) => na(zetKlusKlaar({ id: r.klusId, klaar: true })),
    };
}
