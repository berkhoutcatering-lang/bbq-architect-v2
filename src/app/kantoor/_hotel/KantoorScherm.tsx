'use client';

/** /kantoor: het hele gebouw groot, met rechts wat er voor jou ligt. Alleen beeld; alles komt binnen als eigenschap. */
import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import Gebouw from '@/components/kantoor/Gebouw';
import { gebouwzin, NIET_VOOR_JOU, type Cel } from '@/lib/kantoor/gebouw';
import { ruimteHref } from '@/lib/kantoor/ruimtes';
import { bestellingenSamen, bewaard, type HalTaak } from '@/lib/kantoor/voordeur';
import Regel, { taakRegel } from '../_voordeur/Regel';
import s from '../_voordeur/voordeur.module.css';

const HOOGSTENS = 8;

export default function KantoorScherm({ cellen, nu, rand, werkdag, mist, voorbeeld, medewerker }: { cellen: Cel[]; nu: HalTaak[] | null; rand: HalTaak[] | null; werkdag: boolean; mist: string[]; voorbeeld?: boolean; medewerker?: boolean }) {
    const laadt = nu === null || rand === null;
    const jij = laadt ? [] : bestellingenSamen(werkdag ? nu : [...nu, ...rand]);
    return (
        <div className={`${s.hal} ${s.kantoorscherm}`} data-kantoor>
            <header className={s.gebouwkop}>
                <h1>Kantoor</h1>
                <p className={s.zin}>{gebouwzin(cellen, mist.length > 0, medewerker) || '\u00a0'}</p>
                {voorbeeld && <p className={s.mist}>Dit zijn verzonnen gegevens. <Link href="/kantoor">Terug naar de echte stand</Link></p>}
                {mist.length > 0 && <p className={s.mist} role="status">Niet te lezen: {mist.join(', ')}. Er kan dus iets ontbreken.</p>}
            </header>
            <div className={s.gebouwvak}><Gebouw cellen={cellen} href={voorbeeld ? (id) => `${ruimteHref(id)}?voorbeeld=1` : undefined} /></div>
            <section className={s.lijstje} aria-labelledby="kantoor-jij">
                <h2 id="kantoor-jij">Voor jou{jij.length > 0 && <b>{jij.length}</b>}</h2>
                {laadt ? <p className={s.leeg}>Laden…</p> : jij.length === 0 ? <p className={s.leeg}>{medewerker ? NIET_VOOR_JOU : mist.length ? 'Verder niets gevonden.' : 'Er ligt niets voor je klaar.'}</p>
                    : <ul>{jij.slice(0, HOOGSTENS).map((t) => <Regel key={t.id} r={taakRegel(t)} />)}</ul>}
                {jij.length > HOOGSTENS && <p className={s.leeg}>En nog {jij.length - HOOGSTENS}. Die staan in de kamers.</p>}
                {werkdag && !laadt && !medewerker && <Link href="/kantoor/randzaken" className={s.verder}>{bewaard(rand.length)}<ChevronRight aria-hidden /></Link>}
                {!medewerker && !voorbeeld && <Link href="/kantoor/werkdag" className={s.verder}>Mijn werkdag<ChevronRight aria-hidden /></Link>}
                {!medewerker && <Link href="/kantoor/vandaag" className={s.verder}>Mijn lijstje<ChevronRight aria-hidden /></Link>}
                {!medewerker && <Link href="/kantoor/besluiten" className={s.verder}>Besluiten<ChevronRight aria-hidden /></Link>}
                <Link href="/kantoor/schermen" className={s.verder}>Alle schermen<ChevronRight aria-hidden /></Link>
            </section>
        </div>
    );
}
