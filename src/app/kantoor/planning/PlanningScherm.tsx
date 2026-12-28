'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useToast } from '@/components/Toast';
import { WerkbladKop } from '@/components/werkblad/Werkblad';
import { PLANNING_KEUZES, bereik, bouwPlanning, dagNaam, ingekort, type Bereik, type PlanningKeuze, type PlanningRegel } from '@/lib/planning/planning';
import { usePlanning, type PlanningStand } from '@/lib/planning/usePlanning';
import { amsterdamDag } from '@/lib/today/vandaagBlokken';
import { Mist, PeriodeKnoppen, PlanningDagen } from '../_hotel/pc/PlanningKamer';
import { zetKlusKlaar } from '../week/actions';
import UitMail from './UitMail';
import s from '../_hotel/pc/pc.module.css';

export function PlanningBeeld({ keuze, kies, gekozen, zelf, kiesDagen, stand, vandaag, vink, uitMail }: {
    keuze: PlanningKeuze; kies: (k: PlanningKeuze) => void; gekozen: Bereik; /** Wat er in de velden staat, ook half ingetypt. */ zelf: Partial<Bereik>; kiesDagen: (b: Partial<Bereik>) => void; stand: PlanningStand | null; vandaag: string; vink?: (r: PlanningRegel) => void; /** Bestellingen uit de mail die op een Ja wachten. */ uitMail?: React.ReactNode;
}) {
    const dagen = stand ? bouwPlanning(stand.rijen, gekozen, keuze !== 'periode') : null;
    return (
        <div className={s.planpagina} data-kantoor>
            <div className="wb vd wb-breed wb-alleenkop">
                <WerkbladKop titel="Planning" acties={<>
                    <Link href="/kantoor/week" className="btn btn-ghost">Week klaarzetten</Link>
                    <Link href="/agenda" className="btn btn-ghost">Agenda</Link>
                </>} />
            </div>
            <div className={s.plankop}>
                <PeriodeKnoppen keuze={keuze} kies={kies} />
                {keuze === 'periode' && (
                    <div className={s.datums}>
                        <label>Van <input type="date" value={zelf.van ?? gekozen.van} onChange={(e) => kiesDagen({ ...zelf, van: e.target.value })} /></label>
                        <label>Tot en met <input type="date" value={zelf.tot ?? gekozen.tot} onChange={(e) => kiesDagen({ ...zelf, tot: e.target.value })} /></label>
                    </div>
                )}
            </div>
            {keuze === 'periode' && ingekort(zelf, gekozen) && <p className={s.leeg}>Je ziet hooguit drie maanden, tot en met {dagNaam(gekozen.tot, vandaag)}.</p>}
            {stand && <Mist mist={stand.mist} />}
            {uitMail}
            {!dagen ? <p className={s.leeg}>Laden…</p>
                : dagen.length === 0 ? <p className={s.leeg}>In deze periode staat niets gepland.</p>
                : <ol className={s.dagblokken}><PlanningDagen dagen={dagen} vandaag={vandaag} max={200} vink={vink} /></ol>}
        </div>
    );
}

export default function PlanningScherm() {
    const vraag = useSearchParams().get('t');
    const [keuze, setKeuze] = useState<PlanningKeuze>(PLANNING_KEUZES.find((k) => k.id === vraag)?.id ?? 'week');
    const [zelf, setZelf] = useState<Partial<Bereik>>({});
    const [vandaag, setVandaag] = useState(() => amsterdamDag(new Date()));
    useEffect(() => {
        const t = window.setInterval(() => setVandaag(amsterdamDag(new Date())), 60_000);
        return () => window.clearInterval(t);
    }, []);
    const gekozen = bereik(keuze, vandaag, zelf);
    const toast = useToast();
    const [beurt, setBeurt] = useState(0);
    const ververs = useCallback(() => setBeurt((n) => n + 1), []);
    const vink = (r: PlanningRegel) => {
        void zetKlusKlaar({ id: r.klusId, klaar: !r.klaar }).then((uit) => { if ('error' in uit) toast(uit.error, 'error'); setBeurt((n) => n + 1); }).catch(() => toast('Dat lukte niet. Kijk of je internet hebt.', 'error'));
    };
    return <PlanningBeeld keuze={keuze} kies={setKeuze} gekozen={gekozen} zelf={zelf} kiesDagen={setZelf} stand={usePlanning(gekozen, beurt)} vandaag={vandaag} vink={vink} uitMail={<UitMail gewijzigd={ververs} />} />;
}
