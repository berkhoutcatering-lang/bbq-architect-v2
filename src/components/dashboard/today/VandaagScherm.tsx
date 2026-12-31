'use client';

/**
 * Vandaag: eerst de bestellijst, dan omzet, prio, planning en de souschef. Getallen en korte regels.
 *
 * Dit scherm vraagt alleen op wat het toont (src/lib/today/useVandaag.ts). De
 * lange takenlijst uit alle bronnen staat op /vandaag-oud; de briefing komt
 * van de souschef, op het moment dat je erom vraagt.
 */
import { useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { Plus, Sparkles } from 'lucide-react';
import Button from '@/components/Button';
import { formatEurInt } from '@/lib/format';
import { useVandaag } from '@/lib/today/useVandaag';
import { useMijnTaken } from '@/lib/today/useMijnTaken';
import { OmzetBlok, PlanningBlok, PrioBlok, SpeedyBlok, Tellers } from '@/components/dashboard/today/VandaagBlokken';
import BestellijstLive from '@/components/bestellingen/BestellijstLive';
import { inBeeld } from '@/lib/bestellingen/bestellijst';
import { useBestellijst } from '@/lib/bestellingen/useBestellijst';
import { useOrg } from '@/lib/OrgContext';
import { NAKIJK_HREF } from '@/lib/today/bonnenOpen';
import { zonderAfhalen } from '@/lib/today/vandaagBlokken';
import SouschefChat, { BRIEFING_VRAAG, type SouschefChatHandvat } from '@/components/dashboard/today/SouschefChat';
import '@/styles/blokken.css';

/* Alleen laden als het nodig is: de wizard bij een klik, de onboarding voor wie hem nog niet af heeft. */
const EventWizard = dynamic(() => import('@/components/EventWizard'), { ssr: false });
const PersonaQuiz = dynamic(() => import('@/components/onboarding/PersonaQuiz'), { ssr: false });
const OnboardingRand = dynamic(() => import('@/components/onboarding/OnboardingRand'), { ssr: false });

const datumVoluit = new Intl.DateTimeFormat('nl-NL', { timeZone: 'Europe/Amsterdam', weekday: 'long', day: 'numeric', month: 'long' });

export default function VandaagScherm() {
    const v = useVandaag();
    const { isAdmin } = useOrg();
    const bestel = useBestellijst();
    const chat = useRef<SouschefChatHandvat>(null);
    const [wizardOpen, setWizardOpen] = useState(false);
    const { nu, ...prio } = useMijnTaken(v, 5, useMemo(() => inBeeld(bestel.lijst), [bestel.lijst]));

    const datum = datumVoluit.format(nu);

    return (
        <div className="mobile-safe-bottom min-h-screen" style={{ background: 'var(--bg)', color: 'var(--text)' }}>
            <PersonaQuiz />

            <main className="vd max-w-[1500px] mx-auto px-4 md:px-8 py-6 md:py-10 dashboard-main" style={{ paddingTop: 'max(env(safe-area-inset-top, 0px), 24px)' }}>
                <div className="vd-kop">
                    <div>
                        <div className="vd-datum">Vandaag</div>
                        <h1 className="vd-titel">{datum.charAt(0).toUpperCase() + datum.slice(1)}</h1>
                        <Tellers items={[
                            { naam: 'Mail', waarde: v.mail ? String(v.mail.totaal) : null, href: '/mailbox' },
                            { naam: 'Bonnen na te kijken', waarde: v.bonnenOpen === null ? null : String(v.bonnenOpen), href: isAdmin ? NAKIJK_HREF : '/bonnen' },
                            { naam: 'Open facturen', waarde: v.facturen ? formatEurInt(v.facturen.openCents / 100) : null, href: '/facturen', let: (v.facturen?.teLaat ?? 0) > 0 },
                        ]} />
                    </div>
                    <div className="vd-acties">
                        <Button onClick={() => chat.current?.vraag(BRIEFING_VRAAG)} icon={<Sparkles size={14} />}>Briefing</Button>
                        <Button variant="ghost" onClick={() => setWizardOpen(true)} icon={<Plus size={14} />}>Nieuw event</Button>
                    </div>
                </div>

                <OnboardingRand />

                <div className="vd-raster">
                    <div className="vd-links">
                        <div className="vd-blok"><BestellijstLive stand={bestel} vorm="licht" /></div>
                        <OmzetBlok omzet={v.omzet} geladen={v.geladen} openKassadag={v.openKassadag} />
                        <div className="vd-twee">
                            <PrioBlok taken={prio.taken} meer={prio.meer} geladen={v.geladen} />
                            <PlanningBlok dagen={v.planning && zonderAfhalen(v.planning, v.vandaag)} vandaag={v.vandaag} geladen={v.geladen} />
                        </div>
                        {v.speedy && <SpeedyBlok dag={v.speedy} />}
                    </div>
                    <div className="vd-rechts">
                        <SouschefChat ref={chat} />
                    </div>
                </div>
            </main>

            {wizardOpen && (
                <EventWizard isOpen={wizardOpen} onClose={() => setWizardOpen(false)} onComplete={v.verversen} />
            )}
        </div>
    );
}
