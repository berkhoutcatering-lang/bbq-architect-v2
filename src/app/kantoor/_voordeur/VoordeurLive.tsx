'use client';

/** De voordeur met de echte gegevens. Alleen lezen, behalve de bestellijst (klaarzetten, meegeven, tijd) en iets afvinken. */
import { useMemo } from 'react';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import BestellijstLive from '@/components/bestellingen/BestellijstLive';
import GebruikerMenu from '@/components/werkruimte/GebruikerMenu';
import ZoekKnop from '@/components/werkruimte/ZoekKnop';
import { inBeeld } from '@/lib/bestellingen/bestellijst';
import { useBestellijst } from '@/lib/bestellingen/useBestellijst';
import { useDeuren } from '@/lib/kantoor/useVoordeur';
import { bestellingenSamen, deurFeiten, naastDeLijst, weekTelling } from '@/lib/kantoor/voordeur';
import { geefVraag } from '@/lib/kantoor/vraagdoos';
import { HALVRAGEN } from '@/lib/kantoor/wieZoekt';
import { isSouschefZichtbaar } from '@/lib/navigation';
import type { WeekStand } from '@/lib/kantoor/week/laden';
import { zonderDag } from '@/lib/planning/planning';
import { amsterdamKlok } from '@/lib/today/vandaagBlokken';
import { useOphalen } from '../_werk/useBlad';
import WeekKaart from '../_werk/WeekKaart';
import { useKantoor } from './useKantoor';
import Voordeur from './Voordeur';

const PersonaQuiz = dynamic(() => import('@/components/onboarding/PersonaQuiz'), { ssr: false });
const OnboardingRand = dynamic(() => import('@/components/onboarding/OnboardingRand'), { ssr: false });
const Changelog = dynamic(() => import('@/components/Changelog'), { ssr: false });

export default function VoordeurLive() {
    const router = useRouter();
    const deuren = useDeuren();
    const { v, hal, opties, vandaag, soort, week, planning, nu, alvast, rand, mist, cellen, klusKlaar } = useKantoor();
    const bestel = useBestellijst(true);
    const beeld = useMemo(() => inBeeld(bestel.lijst), [bestel.lijst]);
    /* De korte dagstart van maandag. Wat niet te lezen was, staat er zo; nooit als nul. */
    const telling = useMemo(() => (soort === 'maandag' && week && planning ? weekTelling(planning, zonderDag(week.rijen, vandaag), [...week.mist, ...(bestel.fout ? ['bestellijst'] : [])], vandaag) : null), [soort, week, planning, vandaag, bestel.fout]);
    /* Alleen op maandag: het bestelvoorstel uitrekenen kost de database moeite. */
    const klaarzetten = useOphalen<WeekStand>(soort === 'maandag' ? '/api/kantoor/week' : null);
    const feiten = useMemo(() => deurFeiten({ soort, vandaag, omzet: v.omzet, planning, mail: v.mail }), [soort, vandaag, v.omzet, planning, v.mail]);
    const vraag = isSouschefZichtbaar(opties)
        ? { voorbeelden: HALVRAGEN, stuur: (tekst: string, bijlagen?: Parameters<typeof geefVraag>[0]['bijlagen']) => { geefVraag({ tekst, bijlagen }); router.push('/kantoor/gesprek'); } }
        : null;

    return (
        <>
            {/* Buiten het donkere scherm: deze kaarten volgen het gekozen thema. */}
            <PersonaQuiz /><OnboardingRand />
            <Voordeur
                vandaag={vandaag} klok={amsterdamKlok(hal.klokNu)} voornaam={hal.voornaam} nacht={hal.nacht} lijst={bestel.fout ? null : bestel.lijst}
                bestellingen={<BestellijstLive stand={bestel} vorm="donker" />} nu={nu && naastDeLijst(nu, beeld)} alvast={naastDeLijst(alvast, beeld)} rand={rand} totaal={bestellingenSamen(nu ?? []).length} planning={planning} feiten={feiten} deuren={deuren}
                cellen={cellen} mist={mist} medewerker={hal.medewerker} vraag={vraag}
                telling={telling} week={<WeekKaart week={klaarzetten.data} fout={klaarzetten.fout} />} klusKlaar={klusKlaar}
                acties={<><Changelog /><ZoekKnop /><GebruikerMenu /></>}
            />
        </>
    );
}
