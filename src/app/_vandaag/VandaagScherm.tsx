'use client';

/**
 * Vandaag: omzet, prio, planning en de souschef. Getallen en korte regels.
 *
 * Dit scherm vraagt alleen op wat het toont (src/lib/today/vandaagLaden.ts). De
 * lange takenlijst uit alle bronnen staat op /vandaag-oud; de briefing komt
 * van de souschef, op het moment dat je erom vraagt.
 *
 * `start`: wat de server bij openen al ophaalde (page.tsx). Dan staat alles er
 * in het eerste beeld en verspringt er niets. Zonder `start` laadt het scherm
 * zelf, zoals vroeger.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { Plus, Sparkles } from 'lucide-react';
import Button from '@/components/Button';
import { useAuth } from '@/lib/AuthContext';
import { useSupabase } from '@/lib/useSupabase';
import { formatEurInt } from '@/lib/format';
import { trackOnce } from '@/lib/track';
import { useVandaag } from '@/lib/today/useVandaag';
import { WEGZET_KOLOMMEN, type VandaagStart } from '@/lib/today/vandaagLaden';
import { useOpenNotities } from '@/lib/today/useOpenNotities';
import { useBestellingSeintje } from '@/lib/today/useBestellingSeintje';
import { bestellingTaken } from '@/lib/today/bestelling-taken';
import { wegzetTakenNaarTaken } from '@/lib/today/wegzet-taken';
import { notitiesNaarTaken } from '@/lib/today/notitie-taken';
import { factuurTaak, mailTaak, prioTaken } from '@/lib/today/vandaagBlokken';
import type { Taak } from '@/lib/today/taken-samenvoegen';
import { OmzetBlok, PlanningBlok, PrioBlok, SpeedyBlok, Tellers } from '@/components/dashboard/today/VandaagBlokken';
import SouschefChat, { BRIEFING_VRAAG, type SouschefChatHandvat } from '@/components/dashboard/today/SouschefChat';
import '@/styles/blokken.css';

/* Alleen laden als het nodig is: de wizard bij een klik, de onboarding voor wie hem nog niet af heeft. */
const EventWizard = dynamic(() => import('@/components/EventWizard'), { ssr: false });
const PersonaQuiz = dynamic(() => import('@/components/onboarding/PersonaQuiz'), { ssr: false });
const OnboardingRand = dynamic(() => import('@/components/onboarding/OnboardingRand'), { ssr: false });

const datumVoluit = new Intl.DateTimeFormat('nl-NL', { timeZone: 'Europe/Amsterdam', weekday: 'long', day: 'numeric', month: 'long' });

export default function VandaagScherm({ start }: { start: VandaagStart | null }) {
    const { user } = useAuth();
    const v = useVandaag(start?.vandaag ?? null);
    const chat = useRef<SouschefChatHandvat>(null);
    const [wizardOpen, setWizardOpen] = useState(false);
    /* Eerst het moment van de server: dan is het eerste beeld in de browser gelijk aan de HTML. */
    const [nu, setNu] = useState(() => (start ? new Date(start.nu) : new Date()));
    useEffect(() => {
        const t = window.setInterval(() => setNu(new Date()), 60_000);
        return () => window.clearInterval(t);
    }, []);

    /* Wat er in de winkel apart moet (view winkel_wegzet_taken): elke minuut en
       bij terugkomen in het venster opnieuw, want realtime werkt niet op een view. */
    const wgz = useSupabase<{ id: number }>('winkel_wegzet_taken', start?.wegzet ?? [], {
        columns: WEGZET_KOLOMMEN,
        skipInitialFetch: !!start,
    });
    const wegzetVerversen = wgz.refetch;
    useEffect(() => {
        const t = window.setInterval(wegzetVerversen, 60_000);
        window.addEventListener('focus', wegzetVerversen);
        return () => { window.clearInterval(t); window.removeEventListener('focus', wegzetVerversen); };
    }, [wegzetVerversen]);
    const seintje = useBestellingSeintje(nu, start ? { rijen: start.seintje, nu: start.nu } : null);
    const notities = useOpenNotities(start?.notities ?? null);

    useEffect(() => {
        if (user?.id) trackOnce('signup_completed', `signup_${user.id}`, { userId: user.id });
    }, [user?.id]);

    const prio = useMemo(() => prioTaken({
        winkel: [...bestellingTaken(seintje, nu), ...wegzetTakenNaarTaken(wgz.data || [], nu)],
        notitie: notitiesNaarTaken(notities.rijen, nu, notities.afvinken),
        overig: [v.facturen ? factuurTaak({ aantal: v.facturen.teLaat, cents: v.facturen.teLaatCents }) : null, mailTaak(v.mail)]
            .filter((t): t is Taak => t !== null),
    }), [seintje, wgz.data, notities.rijen, notities.afvinken, v.facturen, v.mail, nu]);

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
                            { naam: 'Bonnen te boeken', waarde: v.bonnenOpen === null ? null : String(v.bonnenOpen), href: '/bonnen' },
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
                        <OmzetBlok omzet={v.omzet} geladen={v.geladen} />
                        <div className="vd-twee">
                            <PrioBlok taken={prio.taken} meer={prio.meer} geladen={v.geladen} />
                            <PlanningBlok dagen={v.planning} vandaag={v.vandaag} geladen={v.geladen} />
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
