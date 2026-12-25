'use client';

/** De kamer Klant met de echte gegevens. Er gaat hier niets naar de klant: een antwoord opent in de mail, een offerte in de offertemaker. */
import { useRouter } from 'next/navigation';
import { useToast } from '@/components/Toast';
import { updateLeadStatus } from '@/app/verkoop/leads/actions';
import { soortDag } from '@/lib/kantoor/dagsoort';
import type { KlantStand } from '@/lib/kantoor/kamerblad/laden';
import { offerteVoorzet } from '@/lib/kantoor/klant/aanvragen';
import { ruimte } from '@/lib/kantoor/ruimtes';
import { bestellingenSamen } from '@/lib/kantoor/voordeur';
import RuimteBeeld from '../_voordeur/RuimteBeeld';
import AanvraagBlad, { type KlantActies } from './AanvraagBlad';
import type { KamerProps } from './KamerRuimte';
import { useOphalen } from './useBlad';

export default function KlantRuimte({ taken, mist, opties, vandaag }: KamerProps) {
    const router = useRouter();
    const toast = useToast();
    const { data, fout } = useOphalen<KlantStand>('/api/kantoor/ruimte/klant');
    const acties: KlantActies = {
        zet: async (id, status) => {
            try {
                const uit = await updateLeadStatus({ id, status });
                return 'error' in uit ? 'Bewaren lukte niet. Probeer het nog eens.' : null;
            } catch { return 'Dat lukte niet. Kijk of je internet hebt.'; }
        },
        /* Dezelfde overdracht als op het scherm Aanvragen. De aanvraag krijgt pas de stand "offerte" als de offerte er echt is. */
        offerte: (id) => {
            const lead = data?.leads.find((l) => l.id === id);
            if (!lead) return;
            try {
                localStorage.setItem('bbq_ai_offerte_wizard_draft', JSON.stringify({ ...offerteVoorzet(lead), savedAt: Date.now() }));
                localStorage.setItem('bbq_lead_convert', JSON.stringify({ leadId: lead.id, email: lead.email ?? '' }));
            } catch { toast('De gegevens van de klant konden niet meegenomen worden. Vul ze zelf in.', 'error'); }
            router.push('/offertes?wizard=true');
        },
    };
    return (
        <RuimteBeeld ruimte={ruimte('klant')!} taken={taken && bestellingenSamen(taken.filter((t) => t.id !== 'aanvragen'))} mist={[...new Set([...mist, ...(data?.mist ?? [])])]} opties={opties} werkdag={soortDag(vandaag) === 'werk'}>
            <AanvraagBlad klant={data} fout={fout} acties={acties} />
        </RuimteBeeld>
    );
}
