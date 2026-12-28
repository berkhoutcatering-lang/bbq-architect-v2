'use client';

/** De voordeur met de echte gegevens. Alleen lezen, behalve de bestellijst (klaarzetten, meegeven, tijd) en iets afvinken. */
import { useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import BestellijstLive from '@/components/bestellingen/BestellijstLive';
import GebruikerMenu from '@/components/werkruimte/GebruikerMenu';
import { useToast } from '@/components/Toast';
import ZoekKnop from '@/components/werkruimte/ZoekKnop';
import { useBestellijst } from '@/lib/bestellingen/useBestellijst';
import { soortDag } from '@/lib/kantoor/dagsoort';
import { useDeuren } from '@/lib/kantoor/useVoordeur';
import { besteltaken, deurFeiten, weekTelling } from '@/lib/kantoor/voordeur';
import { geefVraag } from '@/lib/kantoor/vraagdoos';
import { HALVRAGEN } from '@/lib/kantoor/wieZoekt';
import { isSouschefZichtbaar } from '@/lib/navigation';
import type { WeekStand } from '@/lib/kantoor/week/laden';
import { bereik, bouwPlanning, zonderDag } from '@/lib/planning/planning';
import { usePlanning } from '@/lib/planning/usePlanning';
import { useVandaag } from '@/lib/today/useVandaag';
import { amsterdamDag, amsterdamKlok } from '@/lib/today/vandaagBlokken';
import { useOnderdelen } from '@/lib/useOnderdelen';
import { useOphalen } from '../_werk/useBlad';
import WeekKaart from '../_werk/WeekKaart';
import { rondeKlaar, zetKlusKlaar } from '../week/actions';
import { useHal } from './useHal';
import Voordeur from './Voordeur';

const PersonaQuiz = dynamic(() => import('@/components/onboarding/PersonaQuiz'), { ssr: false });
const OnboardingRand = dynamic(() => import('@/components/onboarding/OnboardingRand'), { ssr: false });
const Changelog = dynamic(() => import('@/components/Changelog'), { ssr: false });

export default function VoordeurLive() {
    const router = useRouter();
    const { opties } = useOnderdelen();
    const deuren = useDeuren();
    const v = useVandaag();
    const bestel = useBestellijst(true);
    const hal = useHal(v, bestel.lijst);
    const vandaag = amsterdamDag(hal.klokNu);
    const soort = soortDag(vandaag);
    const toast = useToast();
    const [beurt, setBeurt] = useState(0);
    const week = usePlanning(bereik('week', vandaag), beurt);
    const planning = useMemo(() => (week ? bouwPlanning(week.rijen, week.bereik, true) : null), [week]);
    /* De korte dagstart van maandag. Wat niet te lezen was, staat er zo; nooit als nul. */
    const telling = useMemo(() => (soort === 'maandag' && week && planning ? weekTelling(planning, zonderDag(week.rijen, vandaag), [...week.mist, ...(bestel.fout ? ['bestellijst'] : [])], vandaag) : null), [soort, week, planning, vandaag, bestel.fout]);
    /* Alleen op maandag: het bestelvoorstel uitrekenen kost de database moeite. */
    const klaarzetten = useOphalen<WeekStand>(soort === 'maandag' ? '/api/kantoor/week' : null);
    const na = (werk: Promise<{ data: unknown } | { error: string }>) => {
        void werk.then((uit) => { if ('error' in uit) toast(uit.error, 'error'); setBeurt((n) => n + 1); }).catch(() => toast('Dat lukte niet. Kijk of je internet hebt.', 'error'));
    };
    const rondes = besteltaken(planning?.find((d) => d.dag === vandaag), (r) => na(rondeKlaar(r.ronde!)));
    const feiten = useMemo(() => deurFeiten({ soort, vandaag, omzet: v.omzet, planning, mail: v.mail }), [soort, vandaag, v.omzet, planning, v.mail]);
    const vraag = isSouschefZichtbaar(opties)
        ? { voorbeelden: HALVRAGEN, stuur: (tekst: string, bijlagen?: Parameters<typeof geefVraag>[0]['bijlagen']) => { geefVraag({ tekst, bijlagen }); router.push('/kantoor/gesprek'); } }
        : null;

    return (
        <>
            {/* Buiten het donkere scherm: deze kaarten volgen het gekozen thema. */}
            <PersonaQuiz /><OnboardingRand />
            <Voordeur
                vandaag={vandaag} klok={amsterdamKlok(hal.klokNu)} voornaam={hal.voornaam} lijst={bestel.fout ? null : bestel.lijst}
                bestellingen={<BestellijstLive stand={bestel} vorm="donker" />} nu={hal.nu && [...rondes, ...hal.nu]} rand={hal.rand} planning={planning} feiten={feiten} deuren={deuren}
                kamers={hal.kamers} opties={opties} mist={[...new Set([...hal.mist, ...(week?.mist ?? [])])]} vraag={vraag}
                telling={telling} week={<WeekKaart week={klaarzetten.data} fout={klaarzetten.fout} />} klusKlaar={(r) => na(zetKlusKlaar({ id: r.klusId, klaar: true }))}
                acties={<><Changelog /><ZoekKnop /><GebruikerMenu /></>}
            />
        </>
    );
}
