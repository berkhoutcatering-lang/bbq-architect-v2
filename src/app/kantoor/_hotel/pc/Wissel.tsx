'use client';

import type { ReactNode } from 'react';
import dynamic from 'next/dynamic';
import type { HotelStand } from '@/lib/kantoor/hotel/stand';
import { useOrg } from '@/lib/OrgContext';
import { usePc } from '@/lib/usePc';

const KantoorPcLive = dynamic(() => import('./KantoorPcLive'));

/** /kantoor: op de pc hetzelfde scherm als het beginscherm, op de telefoon (en voor medewerkers) de bestaande versie. */
export default function Wissel({ mobiel, voorbeeld }: { mobiel: ReactNode; voorbeeld?: HotelStand }) {
    const { isAdmin } = useOrg();
    return usePc() && isAdmin ? <KantoorPcLive voorbeeld={voorbeeld} /> : mobiel;
}
