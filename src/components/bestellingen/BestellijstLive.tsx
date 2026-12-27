'use client';

/** De bestellijst met de echte bestellingen en de echte knoppen. */
import { useMemo } from 'react';
import { useToast } from '@/components/Toast';
import { zetBestellingKlaar, zetOphaaltijd } from '@/app/verkoop/webshop/bestellijst-actions';
import { zetOpgehaald } from '@/app/verkoop/webshop/actions';
import type { BestellijstStand } from '@/lib/bestellingen/useBestellijst';
import Bestellijst, { type BestelActies } from './Bestellijst';

const STORING = 'Dat lukte niet. Kijk of je internet hebt en probeer het nog eens.';

function useBestelActies(verversen: () => Promise<void>): BestelActies {
    const toast = useToast();
    return useMemo(() => ({
        async zetKlaar(b, klaar, nagekeken) {
            try {
                const r = await zetBestellingKlaar({ orderId: b.orderId, dag: b.dag, klaar, nagekeken: nagekeken === true });
                if ('error' in r && r.nakijken) return r.nakijken;
                if ('error' in r) toast(r.error, 'error');
            } catch { toast(STORING, 'error'); }
            await verversen();
            return null;
        },
        async geefMee(b, keuze) {
            try {
                const r = await zetOpgehaald({ orderId: b.orderId, opgehaald: true, restMethode: keuze.restMethode ?? null, leeftijd: keuze.leeftijd ?? null });
                if ('error' in r) { toast(r.error, 'error'); return keuze; }
                toast(r.data.melding.tekst, r.data.melding.soort);
                const u = r.data.uitkomst.uitkomst;
                /* Vraagt de database toch nog iets, dan alleen die stap opnieuw. */
                if (u === 'leeftijd_nodig') return { restMethode: keuze.restMethode };
                if (u === 'rest_nodig') return { leeftijd: keuze.leeftijd === 'vastgesteld' ? 'vastgesteld' : null };
                await verversen();
                return null;
            } catch { toast(STORING, 'error'); return keuze; }
        },
        async zetTijd(b, tijd) {
            try {
                const r = await zetOphaaltijd({ orderId: b.orderId, dag: b.dag, tijd });
                if ('error' in r) { toast(r.error, 'error'); return false; }
                if (r.data.letOp) toast(r.data.letOp, 'warning');
                await verversen();
                return true;
            } catch { toast(STORING, 'error'); return false; }
        },
    }), [toast, verversen]);
}

export default function BestellijstLive({ stand, vorm }: { stand: BestellijstStand; vorm: 'donker' | 'licht' }) {
    const acties = useBestelActies(stand.verversen);
    return <Bestellijst lijst={stand.lijst} vandaag={stand.vandaag} fout={stand.fout} vol={stand.vol} acties={acties} opnieuw={() => void stand.verversen()} vorm={vorm} />;
}
