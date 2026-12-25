'use client';

/** Alles wat op je wacht, verdeeld in "kan niet wachten" en randzaken. Gedeeld door de voordeur, de randzaken en de kamers. Alleen lezen. */
import { useMemo } from 'react';
import type { Bestellijst } from '@/lib/bestellingen/bestellijst';
import { inBeeld } from '@/lib/bestellingen/bestellijst';
import type { KamerStand } from '@/lib/kantoor/hotel/stand';
import { halTaken, type HalTaak } from '@/lib/kantoor/voordeur';
import { useMijnTaken } from '@/lib/today/useMijnTaken';
import type { Vandaag } from '@/lib/today/useVandaag';
import { useStand } from '../_hotel/useStand';

export interface Hal { nu: HalTaak[] | null; rand: HalTaak[] | null; klokNu: Date; kamers: KamerStand[] | null; voornaam: string | null; mist: string[] }

export function useHal(v: Pick<Vandaag, 'facturen' | 'mail' | 'geladen'>, bestellijst: Bestellijst | null): Hal {
    const { taken, nu, bezig, mist } = useMijnTaken(v, 100, useMemo(() => inBeeld(bestellijst), [bestellijst]));
    const { data, fout } = useStand();
    const klaar = v.geladen && !bezig && (data !== null || fout);
    const verdeeld = useMemo(() => (klaar ? halTaken(data?.stand.taken ?? [], taken) : null), [klaar, data, taken]);
    return {
        nu: verdeeld?.nu ?? null, rand: verdeeld?.rand ?? null, klokNu: nu, kamers: data?.stand.kamers ?? null, voornaam: data?.voornaam ?? null,
        /* Een mislukte verversing laat de oude stand staan; ook dan kan er iets nieuws ontbreken. */
        mist: klaar ? [...new Set([...(fout ? ['het kantoor'] : []), ...(data?.stand.mist ?? []), ...mist])] : [],
    };
}
