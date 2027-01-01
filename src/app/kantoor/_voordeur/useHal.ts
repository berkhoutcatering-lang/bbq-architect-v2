'use client';

/** Alles wat op je wacht, verdeeld in "kan niet wachten" en randzaken. Gedeeld door de voordeur, de randzaken en de kamers. Alleen lezen. */
import { useMemo } from 'react';
import type { HotelStand, KamerStand } from '@/lib/kantoor/hotel/stand';
import { useBtwTaak } from '@/lib/kantoor/cijfers/useBtwTaak';
import { useAanvraagTaak } from '@/lib/kantoor/klant/useAanvraagTaak';
import { halTaken, isHerinnering, type HalTaak } from '@/lib/kantoor/voordeur';
import { useMijnTaken } from '@/lib/today/useMijnTaken';
import type { Vandaag } from '@/lib/today/useVandaag';
import { amsterdamDag } from '@/lib/today/vandaagBlokken';
import { useStand } from '../_hotel/useStand';

export interface Hal { nu: HalTaak[] | null; rand: HalTaak[] | null; /** Wat er al gelezen is terwijl de rest nog onderweg is. */ alvast: HalTaak[]; klokNu: Date; kamers: KamerStand[] | null; aiVandaagEur: number | null; voornaam: string | null; /** Wat het kantoor vannacht deed. */ nacht: string | null; mist: string[]; /** Wat op de eigenaar wacht, zit niet in deze stand. */ medewerker: boolean }

export function useHal(v: Pick<Vandaag, 'facturen' | 'mail' | 'geladen'>, begin?: HotelStand): Hal {
    const { taken, nu, bezig, mist } = useMijnTaken(v, 100);
    const { data, fout } = useStand(undefined, begin);
    const vandaag = amsterdamDag(nu), btw = useBtwTaak(vandaag), aanvraag = useAanvraagTaak(vandaag);
    const klaar = v.geladen && !bezig && (data !== null || fout) && btw.klaar && aanvraag.klaar;
    const verdeeld = useMemo(() => {
        const { nu: haast, rand } = halTaken(data?.stand.taken ?? [], taken);
        const eigen = [aanvraag.taak, btw.taak].filter((t): t is HalTaak => t !== null);
        return { nu: [...haast.filter(isHerinnering), ...eigen.filter((t) => !t.rand), ...haast.filter((t) => !isHerinnering(t))], rand: [...eigen.filter((t) => t.rand), ...rand] };
    }, [data, taken, btw.taak, aanvraag.taak]);
    return {
        nu: klaar ? verdeeld.nu : null, rand: klaar ? verdeeld.rand : null, alvast: klaar ? [] : verdeeld.nu, klokNu: nu, kamers: data?.stand.kamers ?? null, aiVandaagEur: data?.stand.kelder.vandaagEur ?? null, voornaam: data?.voornaam ?? null, nacht: data?.stand.nacht ?? null,
        medewerker: data?.stand.medewerker === true,
        /* Een mislukte verversing laat de oude stand staan; ook dan kan er iets nieuws ontbreken. */
        mist: klaar ? [...new Set([...(fout ? ['het kantoor'] : []), ...(data?.stand.mist ?? []), ...(btw.fout ? ['de btw'] : []), ...(aanvraag.fout ? ['de aanvragen'] : []), ...mist])] : [],
    };
}
