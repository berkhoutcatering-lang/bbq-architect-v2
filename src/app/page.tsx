'use client';

/**
 * Het beginscherm. Op de pc het kantoor (het hotel) met Mijn lijstje en de
 * planning; op de telefoon Vandaag, zoals het was. Staat het kantoor uit bij
 * Instellingen → Onderdelen, dan is het overal Vandaag. Vandaag zelf blijft op
 * elk scherm bereikbaar via /vandaag (de knop "Open penthouse").
 */
import { useEffect } from 'react';
import dynamic from 'next/dynamic';
import { useAuth } from '@/lib/AuthContext';
import { trackOnce } from '@/lib/track';
import { useOnderdelen } from '@/lib/useOnderdelen';
import { usePc } from '@/lib/usePc';

const VandaagScherm = dynamic(() => import('@/components/dashboard/today/VandaagScherm'));
const KantoorPcLive = dynamic(() => import('./kantoor/_hotel/pc/KantoorPcLive'));

export default function Beginscherm() {
    const { user } = useAuth();
    const pc = usePc();
    const { verborgen, loading } = useOnderdelen();

    useEffect(() => {
        if (user?.id) trackOnce('signup_completed', `signup_${user.id}`, { userId: user.id });
    }, [user?.id]);

    if (pc === null || (pc && loading)) return null;
    return pc && !verborgen.includes('/kantoor') ? <KantoorPcLive /> : <VandaagScherm />;
}
