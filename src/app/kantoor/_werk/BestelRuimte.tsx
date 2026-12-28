'use client';

/** De kamer Bestellen met de echte gegevens. Een bestelling klaarzetten, de gegevens van een leverancier en een vinkje; er wordt hier niets verstuurd. */
import { useState } from 'react';
import { useToast } from '@/components/Toast';
import { soortDag } from '@/lib/kantoor/dagsoort';
import type { Bestelblad as Blad } from '@/lib/kantoor/bestellen/blad';
import { ruimte } from '@/lib/kantoor/ruimtes';
import { besteltaken, type HalTaak } from '@/lib/kantoor/voordeur';
import type { ZichtbaarheidOpties } from '@/lib/navigation';
import { AFGEVINKT, bereik, bouwPlanning, type PlanningRegel } from '@/lib/planning/planning';
import { usePlanning } from '@/lib/planning/usePlanning';
import RuimteBeeld from '../_voordeur/RuimteBeeld';
import { bestellingIsBesteld, bestellingIsBinnen, haalBestellingWeg, leveringHoortErbij, tochNietBesteld, zetBestellingKlaar, zetLeverancierBestelgegevens, zoekBestelgegevens } from '../bestellen/actions';
import { rondeKlaar } from '../week/actions';
import Bestelblad, { type BestelActies } from './Bestelblad';
import { useOphalen } from './useBlad';

export default function BestelRuimte({ taken, mist, opties, vandaag }: { taken: HalTaak[] | null; mist: string[]; opties: ZichtbaarheidOpties; vandaag: string }) {
    const toast = useToast();
    const { data, fout, ververs } = useOphalen<Blad>('/api/kantoor/bestelblad');
    const [beurt, setBeurt] = useState(0);
    const b = bereik('dag', vandaag);
    const plan = usePlanning(b, beurt);
    const zet = (r: PlanningRegel, klaar: boolean) => {
        void rondeKlaar({ ...r.ronde!, klaar }).then((uit) => { if ('error' in uit) toast(uit.error, 'error'); setBeurt((n) => n + 1); }).catch(() => toast('Dat lukte niet. Kijk of je internet hebt.', 'error'));
    };
    /* Null = gelukt. Ook na een fout verversen: vaak is er dan net iets veranderd. */
    const doe = async (werk: () => Promise<object>): Promise<string | null> => {
        try {
            const uit = await werk();
            setBeurt((n) => n + 1);
            await ververs();
            return 'error' in uit ? String(uit.error) : null;
        } catch { return 'Dat lukte niet. Kijk of je internet hebt.'; }
    };
    const acties: BestelActies = {
        zetKlaar: (leverancierId, plek) => doe(() => zetBestellingKlaar({ leverancierId, plek })),
        haalWeg: (id) => doe(() => haalBestellingWeg({ id })),
        besteld: (k) => doe(() => bestellingIsBesteld({ id: k.id, versie: k.versie })),
        tochNiet: (id) => doe(() => tochNietBesteld({ id })),
        binnen: (id) => doe(() => bestellingIsBinnen({ id })),
        levering: (id, leveringId, ja) => doe(() => leveringHoortErbij({ id, leveringId, ja })),
        zoekAdres: async (leverancierId) => { const uit = await zoekBestelgegevens({ leverancierId }); return 'error' in uit ? uit : uit.data; },
    };
    const dag = plan ? bouwPlanning(plan.rijen, b, true)[0] : undefined;
    const rondes: HalTaak[] = [
        ...besteltaken(dag, (r) => zet(r, true)),
        /* Zelf afgevinkt: dat kan een vergissing zijn. */
        ...(dag?.regels ?? []).filter((r) => r.ronde && r.klaar && r.detail === AFGEVINKT)
            .map((r): HalTaak => ({ id: r.id, titel: r.titel, onder: 'Gedaan', waar: 'Bestellen', plaatje: 'steekwagen', actie: 'Toch niet', href: null, opKlik: () => zet(r, false), ruimte: 'bestellen', rand: null, tijd: '' })),
    ];
    return (
        <RuimteBeeld ruimte={ruimte('bestellen')!} taken={taken && plan ? [...rondes, ...taken] : null} mist={[...new Set([...mist, ...(plan?.mist.includes('leveranciers') ? ['leveranciers'] : [])])]} opties={opties} werkdag={soortDag(vandaag) === 'werk'}>
            <Bestelblad blad={data} fout={fout} vandaag={vandaag} bewaar={(g) => doe(() => zetLeverancierBestelgegevens(g))} acties={acties} />
        </RuimteBeeld>
    );
}
