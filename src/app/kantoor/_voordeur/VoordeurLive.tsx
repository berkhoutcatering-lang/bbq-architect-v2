'use client';

/** De voordeur met de echte gegevens. Alleen lezen, behalve de bestellijst (klaarzetten, meegeven, tijd) en een notitie afvinken. */
import { useMemo } from 'react';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import BestellijstLive from '@/components/bestellingen/BestellijstLive';
import GebruikerMenu from '@/components/werkruimte/GebruikerMenu';
import ZoekKnop from '@/components/werkruimte/ZoekKnop';
import { useBestellijst } from '@/lib/bestellingen/useBestellijst';
import { soortDag } from '@/lib/kantoor/dagsoort';
import { useDeuren } from '@/lib/kantoor/useVoordeur';
import { deurFeiten } from '@/lib/kantoor/voordeur';
import { geefVraag } from '@/lib/kantoor/vraagdoos';
import { SOUSCHEF, isSouschefZichtbaar } from '@/lib/navigation';
import { bereik, bouwPlanning } from '@/lib/planning/planning';
import { usePlanning } from '@/lib/planning/usePlanning';
import { useVandaag } from '@/lib/today/useVandaag';
import { amsterdamDag, amsterdamKlok } from '@/lib/today/vandaagBlokken';
import { useOnderdelen } from '@/lib/useOnderdelen';
import { useHal } from './useHal';
import Voordeur from './Voordeur';

const PersonaQuiz = dynamic(() => import('@/components/onboarding/PersonaQuiz'), { ssr: false });
const OnboardingRand = dynamic(() => import('@/components/onboarding/OnboardingRand'), { ssr: false });
const Changelog = dynamic(() => import('@/components/Changelog'), { ssr: false });

const VOORBEELDEN = ['Vertel me de dag', 'Vertel me de week', 'Wat is de omzet vandaag?'];

export default function VoordeurLive() {
    const router = useRouter();
    const { opties } = useOnderdelen();
    const deuren = useDeuren();
    const v = useVandaag();
    const bestel = useBestellijst(true);
    const hal = useHal(v, bestel.lijst);
    const vandaag = amsterdamDag(hal.klokNu);
    const week = usePlanning(bereik('week', vandaag));
    const planning = useMemo(() => (week ? bouwPlanning(week.rijen, week.bereik, true) : null), [week]);
    const feiten = useMemo(() => deurFeiten({ soort: soortDag(vandaag), vandaag, omzet: v.omzet, planning, mail: v.mail }), [vandaag, v.omzet, planning, v.mail]);
    const vraag = isSouschefZichtbaar(opties)
        ? { voorbeelden: VOORBEELDEN, stuur: (tekst: string, bijlagen?: Parameters<typeof geefVraag>[0]['bijlagen']) => { geefVraag({ tekst, bijlagen }); router.push(SOUSCHEF.href); } }
        : null;

    return (
        <>
            {/* Buiten het donkere scherm: deze kaarten volgen het gekozen thema. */}
            <PersonaQuiz /><OnboardingRand />
            <Voordeur
                vandaag={vandaag} klok={amsterdamKlok(hal.klokNu)} voornaam={hal.voornaam} lijst={bestel.fout ? null : bestel.lijst}
                bestellingen={<BestellijstLive stand={bestel} vorm="donker" />} nu={hal.nu} rand={hal.rand} planning={planning} feiten={feiten} deuren={deuren}
                kamers={hal.kamers} opties={opties} mist={[...new Set([...hal.mist, ...(week?.mist ?? [])])]} vraag={vraag}
                acties={<><Changelog /><ZoekKnop /><GebruikerMenu /></>}
            />
        </>
    );
}
