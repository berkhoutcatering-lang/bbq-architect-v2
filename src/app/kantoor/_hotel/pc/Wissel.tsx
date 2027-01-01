'use client';

import dynamic from 'next/dynamic';
import { soortDag } from '@/lib/kantoor/dagsoort';
import { cellen } from '@/lib/kantoor/gebouw';
import type { HotelStand } from '@/lib/kantoor/hotel/stand';
import { useVoordeur } from '@/lib/kantoor/useVoordeur';
import { halTaken } from '@/lib/kantoor/voordeur';
import { useOrg } from '@/lib/OrgContext';
import { amsterdamDag } from '@/lib/today/vandaagBlokken';
import { usePc } from '@/lib/usePc';
import KantoorScherm from '../KantoorScherm';

const KantoorPcLive = dynamic(() => import('./KantoorPcLive'));
const KantoorLive = dynamic(() => import('../KantoorLive'));

/**
 * /kantoor. De eigenaar ziet het gebouw met alles wat op hem wacht. Heeft hij
 * de nieuwe binnenkomst uitgezet, dan op de pc het vorige scherm. Een
 * medewerker en het voorbeeld krijgen het gebouw met alleen de meegegeven stand.
 */
export default function Wissel({ stand, voorbeeld }: { stand: HotelStand; voorbeeld: boolean }) {
    const { isAdmin } = useOrg();
    const voordeur = useVoordeur();
    const pc = usePc();
    if (pc && isAdmin && voordeur === false) return <KantoorPcLive voorbeeld={voorbeeld ? stand : undefined} />;
    if (isAdmin && !voorbeeld) return <KantoorLive begin={stand} />;
    const vandaag = amsterdamDag(new Date(stand.bijgewerkt)), soort = soortDag(vandaag), taken = halTaken(stand.taken, []);
    return <KantoorScherm cellen={cellen({ soort, vandaag, ...taken, kamers: stand.kamers, planning: null, aiVandaagEur: stand.kelder.vandaagEur })} nu={taken.nu} rand={taken.rand} werkdag={soort === 'werk'} mist={stand.mist} voorbeeld={voorbeeld} medewerker={stand.medewerker} />;
}
