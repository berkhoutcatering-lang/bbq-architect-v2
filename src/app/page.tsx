'use client';

/**
 * Het beginscherm. Op de pc het kantoor (het hotel) met Mijn lijstje en de
 * planning; op de telefoon Vandaag, zoals het was. Staat het kantoor uit bij
 * Instellingen → Onderdelen, of ben je niet de eigenaar, dan is het Vandaag. Vandaag zelf blijft op
 * elk scherm bereikbaar via /vandaag (de knop "Open penthouse").
 */
import { useEffect } from 'react';
import dynamic from 'next/dynamic';
import { useAuth } from '@/lib/AuthContext';
import { useOrg } from '@/lib/OrgContext';
import { trackOnce } from '@/lib/track';
import { useOnderdelen } from '@/lib/useOnderdelen';
import { usePc } from '@/lib/usePc';

const VandaagScherm = dynamic(() => import('@/components/dashboard/today/VandaagScherm'));
const KantoorPcLive = dynamic(() => import('./kantoor/_hotel/pc/KantoorPcLive'));

export default function Beginscherm() {
    const { user } = useAuth();
    const pc = usePc();
    const { verborgen, loading } = useOnderdelen();
    const { isAdmin, loading: orgLaadt } = useOrg();

    useEffect(() => {
        if (user?.id) trackOnce('signup_completed', `signup_${user.id}`, { userId: user.id });
    }, [user?.id]);

    if (pc === null || (pc && (loading || orgLaadt))) return null;
    return pc && isAdmin && !verborgen.includes('/kantoor') ? <KantoorPcLive /> : <VandaagScherm />;
}
