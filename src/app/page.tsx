'use client';

/**
 * Het beginscherm. Voor de eigenaar de voordeur van het kantoor, op pc en
 * telefoon (uit te zetten bij Instellingen → Onderdelen). Staat die uit, dan
 * de vorige binnenkomst: op de pc het kantoor met Mijn lijstje en de planning,
 * op de telefoon Vandaag. Staat het kantoor uit bij
 * Instellingen → Onderdelen, of ben je niet de eigenaar, dan is het Vandaag. Vandaag zelf blijft op
 * elk scherm bereikbaar via /vandaag (de knop "Open penthouse").
 */
import { useEffect } from 'react';
import dynamic from 'next/dynamic';
import { useAuth } from '@/lib/AuthContext';
import { useOrg } from '@/lib/OrgContext';
import { trackOnce } from '@/lib/track';
import { useVoordeur } from '@/lib/kantoor/useVoordeur';
import { useOnderdelen } from '@/lib/useOnderdelen';
import { usePc } from '@/lib/usePc';

const VandaagScherm = dynamic(() => import('@/components/dashboard/today/VandaagScherm'));
const VoordeurLive = dynamic(() => import('./kantoor/_voordeur/VoordeurLive'));
const KantoorPcLive = dynamic(() => import('./kantoor/_hotel/pc/KantoorPcLive'));

export default function Beginscherm() {
    const { user } = useAuth();
    const pc = usePc();
    const voordeur = useVoordeur();
    const { verborgen, loading } = useOnderdelen();
    const { isAdmin, loading: orgLaadt } = useOrg();

    useEffect(() => {
        if (user?.id) trackOnce('signup_completed', `signup_${user.id}`, { userId: user.id });
    }, [user?.id]);

    if (voordeur === null) return null;
    if (voordeur) return <VoordeurLive />;
    if (pc === null || (pc && (loading || orgLaadt))) return null;
    return pc && isAdmin && !verborgen.includes('/kantoor') ? <KantoorPcLive /> : <VandaagScherm />;
}
