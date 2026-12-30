'use client';

/**
 * Eén kamer, voor elke kamer dezelfde opbouw: de tekening met de mensen erin,
 * wat er op jouw tafel ligt, het werkblad, wat het team deed, wie er werkt en
 * de schermen. Alleen beeld; alles komt binnen als eigenschap.
 */
import { useState, type ReactNode } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import Button from '@/components/Button';
import { Leeg, Lijst, Melding, Rij, Werkblad } from '@/components/werkblad/Werkblad';
import type { KamerStand } from '@/lib/kantoor/hotel/stand';
import { ruimteHref, schermenVan, type Ruimte } from '@/lib/kantoor/ruimtes';
import { inBeeld, teamsVan, type Persoon } from '@/lib/kantoor/team';
import type { HalTaak } from '@/lib/kantoor/voordeur';
import type { ZichtbaarheidOpties } from '@/lib/navigation';
import { Schermen } from './Schermlijst';
import { Figuur, Kaart, Team } from './Team';
import s from './ruimte.module.css';

interface Props { ruimte: Ruimte; taken: HalTaak[] | null; /** De stand van de teams; null = nog niet bekend. */ kamers: KamerStand[] | null; mist: string[]; opties: ZichtbaarheidOpties; werkdag: boolean; voorbeeld?: boolean; children?: ReactNode }

export default function RuimteBeeld({ ruimte: r, taken, kamers, mist, opties, werkdag, voorbeeld, children }: Props) {
    const [gekozen, kies] = useState<Persoon | null>(null);
    const teams = teamsVan(r), schermen = schermenVan(r, opties);
    /* Hetzelfde getal als het lampje: op een werkdag telt alleen wat niet kan wachten. */
    const open = (taken ?? []).filter((t) => t.onder !== 'Gedaan'), nu = open.filter((t) => !t.rand).length, later = open.length - nu;
    const telling = !open.length ? undefined : werkdag && later ? [nu && `${nu} vandaag`, `${later} voor zondag`].filter(Boolean).join(', ') : open.length;
    const wacht = werkdag && !!taken?.length && taken.every((t) => t.rand);
    return (
        <Werkblad>
            <header className={s.kop}>
                <div className={s.decor}>
                    <Image src={`/beeld/voordeur/${r.id}.webp`} alt="" width={1020} height={680} unoptimized priority />
                    <div className={s.vloer}>{inBeeld(teams, kamers).map((p) => <Figuur key={p.sleutel} p={p} kies={kies} />)}</div>
                </div>
                <div className={s.titel}><h1>{r.naam}</h1><p>{r.doet}</p></div>
            </header>
            <div className={s.delen}>
                {voorbeeld && <Melding>Dit zijn verzonnen gegevens. <Link href={ruimteHref(r.id)}>Terug naar de echte stand</Link></Melding>}
                {mist.length > 0 && <Melding>Niet te lezen: {mist.join(', ')}. Er kan dus iets ontbreken.</Melding>}
                {(teams.length > 0 || r.schermen.length > 0) && (
                    <Lijst kop="Op jouw tafel" rechts={telling}>
                        {taken === null ? <p role="status">Laden…</p> : taken.length === 0 && children && !mist.length ? <p className={s.jij}>Niets voor jou op dit moment.</p>
                            : taken.length === 0 ? <Leeg titel={mist.length ? 'Niets gevonden' : 'Leeg'} tekst={`Van jou: ${r.jij.charAt(0).toLowerCase()}${r.jij.slice(1)}`} />
                            : taken.map((t) => {
                                /* Je bent hier al: geen link naar dezelfde pagina. */
                                const hier = !t.opKlik && t.href === ruimteHref(r.id);
                                return <Rij key={t.id} titel={t.titel} sub={hier ? [t.onder, 'Staat hieronder'].filter(Boolean).join(' · ') : t.onder} href={t.opKlik || hier ? undefined : t.href ?? undefined} rechts={t.opKlik && <Button variant="ghost" className={s.gedaan} onClick={t.opKlik} aria-label={`${t.actie}: ${t.titel}`}>{t.actie}</Button>} pijl={!t.opKlik && !hier} />;
                            })}
                        {wacht && <p className={s.jij}>Geen haast. Dit staat zondag op je lijst.</p>}
                    </Lijst>
                )}
                {children}
                {teams.length > 0 && <Team teams={teams} stand={kamers} opties={opties} kies={kies} />}
                {schermen.length > 0 && <section className={s.groep}><h2>Schermen</h2><Schermen schermen={schermen} /></section>}
            </div>
            {gekozen && <Kaart p={gekozen} sluit={() => kies(null)} />}
        </Werkblad>
    );
}
