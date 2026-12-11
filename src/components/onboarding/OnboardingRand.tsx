'use client';

/**
 * De onboarding-checklist op Vandaag, zonder dat Vandaag er hele tabellen voor
 * ophaalt. Wie de lijst al af heeft of heeft weggeklikt, vraagt niets op; de
 * rest krijgt drie tellingen (gerechten, offertes, verstuurde offertes).
 */
import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useOrg } from '@/lib/OrgContext';
import { useBrandLogo } from '@/lib/useBrandLogo';
import { trackOnce } from '@/lib/track';
import OnboardingChecklist, { type ChecklistData } from './OnboardingChecklist';

const WEG_KEY = 'bbq_onboarding_checklist_dismissed';
const KLAAR_KEY = 'bbq_onboarding_checklist_klaar';

type Tellingen = Omit<ChecklistData, 'hasLogo'>;

function Lijst({ tellingen }: { tellingen: Tellingen }) {
    const brand = useBrandLogo();
    const data: ChecklistData = { ...tellingen, hasLogo: !!brand?.logoUrl };
    const klaar = data.hasLogo && data.hasOwnGerecht && data.hasRealOfferte && data.hasSentOfferte;
    useEffect(() => {
        if (!klaar) return;
        try { localStorage.setItem(KLAAR_KEY, '1'); } catch { /* geen opslag: volgende keer opnieuw tellen */ }
    }, [klaar]);
    return <OnboardingChecklist data={data} />;
}

export default function OnboardingRand() {
    const { orgId } = useOrg();
    const [tellingen, setTellingen] = useState<Tellingen | null>(null);

    useEffect(() => {
        if (!orgId || !supabase) return;
        try {
            if (localStorage.getItem(KLAAR_KEY) === '1' || localStorage.getItem(WEG_KEY) === '1') return;
        } catch { /* geen opslag: gewoon tellen */ }
        let weg = false;
        const sb = supabase;
        const tel = (tabel: 'gerechten' | 'offertes') => sb.from(tabel).select('id', { count: 'exact', head: true }).eq('organization_id', orgId);
        void Promise.all([tel('gerechten'), tel('offertes'), tel('offertes').in('status', ['verzonden', 'geaccepteerd'])]).then(([g, o, v]) => {
            if (weg || g.error || o.error || v.error) return;
            const verstuurd = v.count ?? 0;
            if (verstuurd > 0) trackOnce('first_offerte_sent', 'first_offerte_sent', { count: verstuurd });
            setTellingen({ hasOwnGerecht: (g.count ?? 0) > 0, hasRealOfferte: (o.count ?? 0) > 0, hasSentOfferte: verstuurd > 0 });
        });
        return () => { weg = true; };
    }, [orgId]);

    return tellingen ? <Lijst tellingen={tellingen} /> : null;
}
