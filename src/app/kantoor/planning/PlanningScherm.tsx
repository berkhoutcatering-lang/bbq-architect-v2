'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { PLANNING_KEUZES, bereik, bouwPlanning, type Bereik, type PlanningKeuze } from '@/lib/planning/planning';
import { usePlanning, type PlanningStand } from '@/lib/planning/usePlanning';
import { amsterdamDag } from '@/lib/today/vandaagBlokken';
import { Mist, PeriodeKnoppen, PlanningDagen } from '../_hotel/pc/PlanningKamer';
import s from '../_hotel/pc/pc.module.css';

export function PlanningBeeld({ keuze, kies, gekozen, kiesDagen, stand, vandaag }: {
    keuze: PlanningKeuze; kies: (k: PlanningKeuze) => void; gekozen: Bereik; kiesDagen: (b: Partial<Bereik>) => void; stand: PlanningStand | null; vandaag: string;
}) {
    const dagen = stand ? bouwPlanning(stand.rijen, gekozen, keuze !== 'periode') : null;
    return (
        <div className={s.planpagina}>
            <div className={s.plankop}>
                <h1>Planning</h1>
                <PeriodeKnoppen keuze={keuze} kies={kies} />
                {keuze === 'periode' && (
                    <div className={s.datums}>
                        <label>Van <input type="date" value={gekozen.van} onChange={(e) => kiesDagen({ ...gekozen, van: e.target.value })} /></label>
                        <label>Tot en met <input type="date" value={gekozen.tot} onChange={(e) => kiesDagen({ ...gekozen, tot: e.target.value })} /></label>
                    </div>
                )}
                <Link href="/agenda" className={s.meer}>Agenda</Link>
            </div>
            {stand && <Mist mist={stand.mist} />}
            {!dagen ? <p className={s.leeg}>Laden…</p>
                : dagen.length === 0 ? <p className={s.leeg}>In deze periode staat niets gepland.</p>
                : <ol className={s.dagblokken}><PlanningDagen dagen={dagen} vandaag={vandaag} max={200} /></ol>}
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
    return <PlanningBeeld keuze={keuze} kies={setKeuze} gekozen={gekozen} kiesDagen={setZelf} stand={usePlanning(gekozen)} vandaag={vandaag} />;
}
