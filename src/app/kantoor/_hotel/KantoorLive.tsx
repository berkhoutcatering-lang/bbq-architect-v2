'use client';

/** Het gebouw met de echte gegevens van de eigenaar; dezelfde haak als het beginscherm. */
import type { HotelStand } from '@/lib/kantoor/hotel/stand';
import { useKantoor } from '../_voordeur/useKantoor';
import KantoorScherm from './KantoorScherm';

export default function KantoorLive({ begin }: { begin: HotelStand }) {
    const { cellen, nu, rand, soort, mist } = useKantoor(begin);
    return <KantoorScherm cellen={cellen} nu={nu} rand={rand} werkdag={soort === 'werk'} mist={mist} />;
}
