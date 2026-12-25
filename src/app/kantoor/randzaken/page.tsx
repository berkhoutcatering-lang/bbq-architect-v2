'use client';

import { useVandaag } from '@/lib/today/useVandaag';
import { useHal } from '../_voordeur/useHal';
import Randzaken from '../_voordeur/Randzaken';

/** /kantoor/randzaken — wat het kantoor bewaart voor zondag. Alleen lezen; elke regel gaat naar het scherm waar je hem afhandelt. */
export default function RandzakenPagina() {
    const { rand, mist } = useHal(useVandaag(), null);
    return <Randzaken rand={rand} mist={mist} />;
}
