'use client';

import { useEffect, useState } from 'react';
import { zetHandmatigeBestelling } from '@/app/winkel/actions';
import { useToast } from '@/components/Toast';
import { eindeVanWeek } from '@/lib/kantoor/dagsoort';
import type { WeekStand } from '@/lib/kantoor/week/laden';
import { bouwPlanning, zonderDag } from '@/lib/planning/planning';
import { usePlanning } from '@/lib/planning/usePlanning';
import { amsterdamDag } from '@/lib/today/vandaagBlokken';
import { useOphalen } from '../_werk/useBlad';
import WeekBeeld from '../_werk/WeekBeeld';
import { bekijkVoorbereiding, maakVoorbereiding, markeerGevraagd, stelOpnieuwVoor, verdeelKlussen, zetKlusKlaar } from './actions';

export default function WeekLive() {
    const toast = useToast();
    const [vandaag, setVandaag] = useState(() => amsterdamDag(new Date()));
    useEffect(() => {
        const t = window.setInterval(() => setVandaag(amsterdamDag(new Date())), 60_000);
        return () => window.clearInterval(t);
    }, []);
    const { data: week, fout, ververs } = useOphalen<WeekStand>('/api/kantoor/week');
    const [beurt, setBeurt] = useState(0);
    const b = { van: vandaag, tot: eindeVanWeek(vandaag) };
    const plan = usePlanning(b, beurt);

    /* Na elke wijziging het bord én de stappen opnieuw: ze tonen hetzelfde. */
    const na = async (uit: { data: unknown } | { error: string }, goed: string) => {
        setBeurt((n) => n + 1);
        await ververs();
        if ('error' in uit) return uit.error;
        toast(goed, 'success');
        return null;
    };
    return (
        <WeekBeeld week={week} fout={fout} planning={plan ? bouwPlanning(plan.rijen, b, true) : null} los={plan ? zonderDag(plan.rijen, vandaag) : []} mist={plan?.mist ?? []} vandaag={vandaag} acties={{
            verdeel: async (klussen) => na(await verdeelKlussen({ klussen }), klussen.some((k) => k.dag) ? 'De klussen staan in Planning.' : 'Deze stelt het kantoor niet meer voor.'),
            bekijk: (eventId) => bekijkVoorbereiding({ eventId }),
            bereidVoor: async (eventId, gezien) => na(await maakVoorbereiding({ eventId, gezien }), 'De taken staan bij de opdracht.'),
            opnieuw: async () => na(await stelOpnieuwVoor(), 'Ze staan er weer bij.'),
            klusKlaar: async (id, klaar) => na(await zetKlusKlaar({ id, klaar }), klaar ? 'Klaar.' : 'Staat weer open.'),
            opLijst: async (productId, aantal) => na(await zetHandmatigeBestelling({ productId, aantal }), 'Staat op de bestellijst van de winkel.'),
            gevraagd: async (orderId) => na(await markeerGevraagd({ orderId }), 'Onthouden. Vul het antwoord in bij de bestelling.'),
        }} />
    );
}
