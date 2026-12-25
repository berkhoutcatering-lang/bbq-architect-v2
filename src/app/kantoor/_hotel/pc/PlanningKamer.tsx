'use client';

/**
 * De kamer Planning: vandaag, twee dagen, een week of een periode. Dezelfde
 * onderdelen op het beginscherm (klein) en op /kantoor/planning (groot).
 */
import Link from 'next/link';
import { CalendarClock, ChevronRight } from 'lucide-react';
import Button from '@/components/Button';
import { PLANNING_KEUZES, SOORT_NAAM, bereik, bouwPlanning, dagNaam, type Bereik, type PlanningDag, type PlanningKeuze, type PlanningRegel } from '@/lib/planning/planning';
import type { PlanningStand } from '@/lib/planning/usePlanning';
import s from './pc.module.css';

export function PeriodeKnoppen({ keuze, kies }: { keuze: PlanningKeuze; kies: (k: PlanningKeuze) => void }) {
    return (
        <div className={s.periodes} role="group" aria-label="Hoe ver vooruit">
            {PLANNING_KEUZES.map((k) => (
                <Button key={k.id} variant="ghost" className={s.periode} aria-pressed={k.id === keuze} onClick={() => kies(k.id)}>{k.naam}</Button>
            ))}
        </div>
    );
}

/** `zonderAfhalen`: de bestellijst staat ernaast, dan alleen het aantal en niet elke bestelling nog een keer. */
export function PlanningDagen({ dagen: alle, vandaag, max, zonderAfhalen, vink }: { dagen: PlanningDag[]; vandaag: string; max: number; zonderAfhalen?: boolean; /** Een keukenklus klaarmelden of weer openzetten. */ vink?: (r: PlanningRegel) => void }) {
    const dagen = zonderAfhalen ? alle.map((d) => ({ ...d, regels: d.regels.filter((r) => r.soort !== 'afhalen') })) : alle;
    return dagen.map((d) => (
        <li key={d.dag} className={s.dag}>
            <h3 className={s.dagkop}>
                <span>{dagNaam(d.dag, vandaag)}</span>
                {d.afhalen > 0 && <small>{d.afhalen} afhalen</small>}
            </h3>
            {d.regels.length === 0 && <p className={s.leeg}>{d.afhalen > 0 ? 'Alleen bestellingen.' : 'Niets gepland.'}</p>}
            {d.regels.slice(0, max).map((r) => {
                const inhoud = <>
                    <span className={s.plansoort}>{r.tijd || SOORT_NAAM[r.soort]}</span>
                    <span className={s.plantekst}><b>{r.titel}</b>{r.klaar && r.soort === 'afhalen' ? <small>opgehaald</small> : r.detail && <small>{r.detail}</small>}</span>
                </>;
                const vast = { className: s.planregel, 'data-klaar': r.klaar || undefined };
                if (vink && r.klusId) return <div key={r.id} {...vast}>{inhoud}<Button variant="ghost" className={s.vink} aria-pressed={r.klaar} onClick={() => vink(r)}>{r.klaar ? 'Toch niet' : 'Klaar'}</Button></div>;
                return r.href ? <Link key={r.id} href={r.href} {...vast}>{inhoud}</Link> : <div key={r.id} {...vast}>{inhoud}</div>;
            })}
            {d.regels.length > max && <p className={s.leeg}>en nog {d.regels.length - max}</p>}
        </li>
    ));
}

/** Eén zin als er bronnen ontbreken, anders niets: leeg is iets anders dan niet geladen. */
export function Mist({ mist }: { mist: string[] }) {
    return mist.length ? <p className={s.mist} role="alert">Kon niet laden: {mist.join(', ')}. De planning is niet compleet.</p> : null;
}

export default function PlanningKamer({ keuze, kies, stand, vandaag, zonderAfhalen }: { keuze: PlanningKeuze; kies: (k: PlanningKeuze) => void; stand: PlanningStand | null; vandaag: string; zonderAfhalen?: boolean }) {
    const b: Bereik = bereik(keuze, vandaag);
    const dagen = stand ? bouwPlanning(stand.rijen, b, keuze !== 'periode') : null;
    return (
        <section className={s.planning} aria-label="Planning">
            <div className={s.planningkop}>
                <h2 className={s.eyebrow}><CalendarClock aria-hidden />Planning</h2>
                <Link href={`/kantoor/planning?t=${keuze}`} className={s.meer} aria-label="Open de hele planning">Open<ChevronRight aria-hidden /></Link>
            </div>
            <PeriodeKnoppen keuze={keuze} kies={kies} />
            {stand && <Mist mist={stand.mist} />}
            {!dagen ? <p className={s.leeg}>Laden…</p>
                : dagen.length === 0 ? <p className={s.leeg}>Niets gepland de komende vier weken.</p>
                : <ol className={s.dagen} tabIndex={0} aria-label="Wat er gepland staat"><PlanningDagen dagen={dagen} vandaag={vandaag} max={keuze === 'dag' ? 40 : 6} zonderAfhalen={zonderAfhalen} /></ol>}
        </section>
    );
}
