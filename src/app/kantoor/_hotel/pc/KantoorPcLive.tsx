'use client';

/** Het kantoor op de pc met de echte gegevens. Alleen lezen, behalve de bestellijst (klaarzetten, meegeven, tijd invullen) en een notitie afvinken. */
import { useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import { mijnLijst } from '@/lib/kantoor/hotel/lijst';
import type { HotelStand } from '@/lib/kantoor/hotel/stand';
import { bereik, type PlanningKeuze } from '@/lib/planning/planning';
import { usePlanning } from '@/lib/planning/usePlanning';
import { useMijnTaken } from '@/lib/today/useMijnTaken';
import { useVandaag } from '@/lib/today/useVandaag';
import { amsterdamDag, amsterdamKlok } from '@/lib/today/vandaagBlokken';
import BestellijstLive from '@/components/bestellingen/BestellijstLive';
import { bestelzin, inBeeld } from '@/lib/bestellingen/bestellijst';
import { useBestellijst } from '@/lib/bestellingen/useBestellijst';
import { useStand } from '../useStand';
import KantoorPc from './KantoorPc';

const PersonaQuiz = dynamic(() => import('@/components/onboarding/PersonaQuiz'), { ssr: false });
const OnboardingRand = dynamic(() => import('@/components/onboarding/OnboardingRand'), { ssr: false });

/** `voorbeeld`: verzonnen stand uit ?voorbeeld=1; dan ook geen echte taken ernaast. */
export default function KantoorPcLive({ voorbeeld }: { voorbeeld?: HotelStand }) {
    const v = useVandaag();
    const bestel = useBestellijst();
    const { taken, nu, bezig, mist } = useMijnTaken(v, 100, useMemo(() => inBeeld(bestel.lijst), [bestel.lijst]));
    const { data, fout } = useStand(voorbeeld);
    const [keuze, setKeuze] = useState<PlanningKeuze>('dag');
    const vandaag = amsterdamDag(nu);
    const planning = usePlanning(bereik(keuze, vandaag));
    const klaar = Boolean(voorbeeld) || (v.geladen && !bezig && (data !== null || fout));
    /* Een mislukte verversing laat de oude stand staan; ook dan kan er iets nieuws ontbreken. */
    const ontbreekt = voorbeeld || !klaar ? [] : [...new Set([...(fout ? ['het kantoor'] : []), ...(data?.stand.mist ?? []), ...mist])];
    const lijst = useMemo(() => (klaar ? mijnLijst(data?.stand.taken ?? [], voorbeeld ? [] : taken) : null), [klaar, data, taken, voorbeeld]);

    return (
        <>
            {/* Buiten het donkere scherm: deze kaarten volgen het gekozen thema. */}
            {!voorbeeld && <><PersonaQuiz /><OnboardingRand /></>}
            <KantoorPc
                stand={data?.stand ?? null} mist={ontbreekt} voornaam={data?.voornaam ?? null} taken={lijst} voorbeeld={Boolean(voorbeeld)}
                omzet={v.omzet ? { vandaag: v.omzet.vandaag.cents, week: v.omzet.week.cents } : null}
                bestellingen={voorbeeld ? undefined : <BestellijstLive stand={bestel} vorm="donker" />} bestelzin={voorbeeld || !bestel.lijst || bestel.fout ? null : bestelzin(bestel.lijst)}
                vandaag={vandaag} uur={Number(amsterdamKlok(nu).slice(0, 2))} planning={planning} keuze={keuze} kies={setKeuze}
            />
        </>
    );
}
