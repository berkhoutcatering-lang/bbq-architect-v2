'use client';

import type { ReactNode } from 'react';
import dynamic from 'next/dynamic';
import type { HotelStand } from '@/lib/kantoor/hotel/stand';
import { useVoordeur } from '@/lib/kantoor/useVoordeur';
import { useOrg } from '@/lib/OrgContext';
import { usePc } from '@/lib/usePc';

const KantoorPcLive = dynamic(() => import('./KantoorPcLive'));

/**
 * /kantoor. Met de nieuwe binnenkomst is dit op elk scherm het getekende
 * gebouw; het beginscherm is de voordeur. Staat die uit: op de pc hetzelfde
 * scherm als het beginscherm, op de telefoon (en voor medewerkers) het gebouw.
 */
export default function Wissel({ mobiel, voorbeeld }: { mobiel: ReactNode; voorbeeld?: HotelStand }) {
    const { isAdmin } = useOrg();
    const voordeur = useVoordeur();
    const pc = usePc();
    return pc && isAdmin && voordeur === false ? <KantoorPcLive voorbeeld={voorbeeld} /> : mobiel;
}
