'use client';

/** Eén kamer: wat het kantoor er doet, wat er op je tafel ligt en de schermen. Alleen beeld. */
import type { ReactNode } from 'react';
import Image from 'next/image';
import Button from '@/components/Button';
import { Leeg, Lijst, Melding, Rij, Werkblad } from '@/components/werkblad/Werkblad';
import { KAMERS } from '@/lib/kantoor/hotel/register';
import { schermenVan, type Ruimte } from '@/lib/kantoor/ruimtes';
import type { HalTaak } from '@/lib/kantoor/voordeur';
import type { ZichtbaarheidOpties } from '@/lib/navigation';
import { Schermen } from './Schermlijst';
import s from './ruimte.module.css';

export default function RuimteBeeld({ ruimte: r, taken, mist, opties, werkdag, children }: { ruimte: Ruimte; taken: HalTaak[] | null; mist: string[]; opties: ZichtbaarheidOpties; werkdag: boolean; children?: ReactNode }) {
    const agents = KAMERS.filter((k) => r.agents.includes(k.slug));
    const wacht = werkdag && !!taken?.length && taken.every((t) => t.rand);
    return (
        <Werkblad>
            <header className={s.kop}>
                <div className={s.decor}><Image src={`/beeld/voordeur/${r.id}.webp`} alt="" width={720} height={480} unoptimized priority /></div>
                <div className={s.titel}><h1>{r.naam}</h1><p>{r.doet}</p></div>
            </header>
            <div className={s.delen}>
                {mist.length > 0 && <Melding>Niet te lezen: {mist.join(', ')}. Er kan dus iets ontbreken.</Melding>}
                <Lijst kop="Op jouw tafel" rechts={taken?.length || undefined}>
                    {taken === null ? <p role="status">Laden…</p> : taken.length === 0 && children && !mist.length ? <p className={s.jij}>Niets voor jou op dit moment.</p>
                        : taken.length === 0 ? <Leeg titel={mist.length ? 'Niets gevonden' : 'Leeg'} tekst={`Van jou: ${r.jij.charAt(0).toLowerCase()}${r.jij.slice(1)}`} />
                        : taken.map((t) => <Rij key={t.id} titel={t.titel} sub={t.onder} href={t.opKlik ? undefined : t.href ?? undefined} rechts={t.opKlik && <Button variant="ghost" className={s.gedaan} onClick={t.opKlik} aria-label={`${t.actie}: ${t.titel}`}>{t.actie}</Button>} pijl={!t.opKlik} />)}
                    {wacht && <p className={s.jij}>Geen haast. Dit staat zondag op je lijst.</p>}
                </Lijst>
                {children}
                <section className={s.groep}><h2>Schermen</h2><Schermen schermen={schermenVan(r, opties)} /></section>
                {agents.length > 0 && (
                    <Lijst kop="Wie hier werken">
                        {agents.map((k) => <Rij key={k.slug} titel={k.naam} sub={`${k.agents.length} agents en een controleur. Bekijk wat ze deden.`} href={`/kantoor/kamer/${k.slug}`} pijl />)}
                    </Lijst>
                )}
            </div>
        </Werkblad>
    );
}
