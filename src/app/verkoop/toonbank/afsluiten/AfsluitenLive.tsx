'use client';

import { useRouter } from 'next/navigation';
import { koppelKassabon, maakKassabonLos, zoekKassabonnen } from './actions';
import Afsluiten, { type SluitActies } from './Afsluiten';
import type { SluitStand } from './laden';

const ACTIES: SluitActies = {
    zoek: (order, zoek) => zoekKassabonnen({ order, zoek }),
    koppel: (order, bon) => koppelKassabon({ order, bon }),
    los: (order) => maakKassabonLos({ order }),
};

export default function AfsluitenLive(props: SluitStand & { isAdmin: boolean; begin: string }) {
    const router = useRouter();
    return <Afsluiten {...props} acties={ACTIES} klaar={() => router.refresh()} />;
}
