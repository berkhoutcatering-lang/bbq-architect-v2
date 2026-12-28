'use client';

/**
 * De voordeur van BBQ Architect: het beginscherm op pc en telefoon.
 *
 * Van boven naar beneden: wie je bent en wat er speelt, de vaste deuren, de
 * bestellingen van klanten, wat vandaag moet (op zondag en maandag de
 * randzaken) en de kamers. Alleen beeld: alles komt als eigenschap binnen,
 * zodat het proefscherm hem zonder database kan tonen.
 */
import type { ReactNode } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { Check, ChevronRight } from 'lucide-react';
import Button from '@/components/Button';
import { DEURICOON } from '@/components/kantoor/deuricoon';
import Vraagbalk from '@/components/kantoor/Vraagbalk';
import type { Bijlage } from '@/app/souschef/_lib/useSouschef';
import type { Bestellijst } from '@/lib/bestellingen/bestellijst';
import { soortDag } from '@/lib/kantoor/dagsoort';
import type { KamerStand } from '@/lib/kantoor/hotel/stand';
import { KAMERTEGELS, ruimteHref, schermenVan } from '@/lib/kantoor/ruimtes';
import type { Deur } from '@/lib/kantoor/useVoordeur';
import { bewaard, dagLijn, groet, halzin, isHerinnering, kamerlamp, type DagRij, type DeurId, type HalTaak, type WeekTelling } from '@/lib/kantoor/voordeur';
import type { ZichtbaarheidOpties } from '@/lib/navigation';
import type { PlanningDag, PlanningRegel } from '@/lib/planning/planning';
import Randlijst from './Randlijst';
import s from './voordeur.module.css';

export interface VoordeurProps {
    vandaag: string;
    /** "11:20" */
    klok: string;
    voornaam: string | null;
    lijst: Bestellijst | null;
    bestellingen: ReactNode;
    /** null = nog aan het laden. */
    nu: HalTaak[] | null;
    rand: HalTaak[] | null;
    planning: PlanningDag[] | null;
    feiten: Record<DeurId, string>;
    deuren: Deur[];
    kamers: KamerStand[] | null;
    opties: ZichtbaarheidOpties;
    /** Wat niet gelezen kon worden. */
    mist: string[];
    /** Rechtsboven: zoeken, nieuws en je eigen menu. */
    acties?: ReactNode;
    /** Maandag: de week klaarzetten. */
    week?: ReactNode;
    /** Maandag: wat er deze week staat, voor de zin bovenaan. */
    telling?: WeekTelling | null;
    /** Een keukenklus van vandaag afvinken. */
    klusKlaar?: (r: PlanningRegel) => void;
    /** null = de souschef staat uit. */
    vraag: { voorbeelden: string[]; stuur: (tekst: string, bijlagen?: Bijlage[]) => void } | null;
}

const WEEKDAG = new Intl.DateTimeFormat('nl-NL', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' });
const datum = (dag: string) => { const t = WEEKDAG.format(new Date(`${dag}T12:00:00Z`)); return t.charAt(0).toUpperCase() + t.slice(1); };

function Regel({ r }: { r: DagRij }) {
    const tekst = <span className={s.regeltekst}><strong>{r.titel}</strong>{r.onder && <small>{r.onder}</small>}</span>;
    const tijd = r.tijd && <time>{r.tijd}</time>;
    return (
        <li className={s.regel} data-klaar={r.klaar || undefined}>
            {r.href && !r.opKlik ? <Link href={r.href}>{tijd}{tekst}{r.klaar ? <Check aria-label="klaar" /> : <ChevronRight aria-hidden />}</Link>
                : <div>{r.href ? <Link href={r.href} className={s.regellink}>{tijd}{tekst}</Link> : <>{tijd}{tekst}</>}{r.klaar && !r.opKlik && <Check aria-label="klaar" />}{r.opKlik && <Button variant="ghost" className={s.stil} onClick={r.opKlik} aria-label={`${r.actie}: ${r.titel}`}>{r.actie}</Button>}</div>}
        </li>
    );
}

export default function Voordeur({ vandaag, klok, voornaam, lijst, bestellingen, nu, rand, planning, feiten, deuren, kamers, opties, mist, acties, week, telling, klusKlaar, vraag }: VoordeurProps) {
    const soort = soortDag(vandaag);
    const laadt = nu === null || rand === null;
    const herinneringen = (nu ?? []).filter(isHerinnering);
    const lijn = dagLijn(planning?.find((d) => d.dag === vandaag), (nu ?? []).filter((t) => !isHerinnering(t)), klok, klusKlaar);
    const leeg = !lijn.eerder.length && !lijn.straks.length && !lijn.zonderTijd.length;
    const randen = rand ?? [];
    const dringend = soort !== 'werk' && !leeg;

    const dagpaneel = (
        <section className={s.lijstje} aria-labelledby="hal-dag">
            <h2 id="hal-dag">{soort === 'werk' ? 'Te doen vandaag' : 'Vandaag'}</h2>
            {lijn.eerder.length + lijn.straks.length > 0 && (
                <ul>
                    {lijn.eerder.map((r) => <Regel key={r.id} r={r} />)}
                    <li className={s.nu}><span>Nu {klok}</span></li>
                    {lijn.straks.map((r) => <Regel key={r.id} r={r} />)}
                </ul>
            )}
            {lijn.zonderTijd.length > 0 && <>{lijn.eerder.length + lijn.straks.length > 0 && <h3>Zonder vaste tijd</h3>}<ul>{lijn.zonderTijd.map((r) => <Regel key={r.id} r={r} />)}</ul></>}
            {leeg && <p className={s.leeg}>{laadt || !planning ? 'Laden…' : mist.length ? 'Verder niets gevonden.' : 'Niets meer te doen vandaag.'}</p>}
            {soort === 'werk' && !laadt && <Link href="/kantoor/randzaken" className={s.verder}>{bewaard(randen.length)}<ChevronRight aria-hidden /></Link>}
        </section>
    );

    return (
        <div className={s.hal} data-voordeur data-dag={soort}>
            <section className={s.penthouse}>
                {acties && <div className={s.acties}>{acties}</div>}
                <div className={s.welkom}>
                    <p className={s.datum}>{datum(vandaag)}, {klok}</p>
                    <h1>{groet(Number(klok.slice(0, 2)))}{voornaam ? `, ${voornaam}` : ''}</h1>
                    <p className={s.zin}>{laadt ? '\u00a0' : halzin({ soort, vandaag, lijst, nu: nu!.length, rand: randen.length, onzeker: mist.length > 0, week: telling })}</p>
                </div>
                {vraag && (
                    <div className={s.vraag}>
                        <Vraagbalk onStuur={vraag.stuur} />
                        <div className={s.chips}>{vraag.voorbeelden.map((v) => <Button key={v} variant="ghost" className={s.chip} onClick={() => vraag.stuur(v)}>{v}</Button>)}</div>
                    </div>
                )}
            </section>

            <nav className={s.deuren} aria-label="Vaste deuren">
                {deuren.map((d) => {
                    const Icoon = DEURICOON[d.id];
                    return (
                        <Link key={d.id} href={d.href} {...(d.nieuwTabblad ? { target: '_blank', rel: 'noopener' } : {})}>
                            <Icoon aria-hidden /><span><strong>{d.naam}</strong>{feiten[d.id] && <small>{feiten[d.id]}</small>}</span>
                        </Link>
                    );
                })}
            </nav>

            <div className={s.zij}>
                {mist.length > 0 && <p className={s.mist} role="status">Niet te lezen: {mist.join(', ')}. Er kan dus iets ontbreken.</p>}
                {herinneringen.length > 0 && (
                    <section className={s.lijstje} aria-labelledby="hal-herinnering">
                        <h2 id="hal-herinnering">{herinneringen.length === 1 ? 'Betalingsherinnering' : 'Betalingsherinneringen'}</h2>
                        <ul>{herinneringen.map((t) => <Regel key={t.id} r={{ id: t.id, tijd: '', titel: t.titel, onder: t.onder, klaar: false, href: t.href }} />)}</ul>
                    </section>
                )}
                <section className={s.lijstje}>{bestellingen}</section>
                {(soort === 'werk' || dringend) && dagpaneel}
                {soort !== 'werk' && (
                    <section className={`${s.lijstje} ${s.randen}`} aria-labelledby="hal-rand">
                        <h2 id="hal-rand">Randzaken{randen.length > 0 && <b>{randen.length}</b>}</h2>
                        {laadt ? <p className={s.leeg}>Laden…</p> : <Randlijst taken={randen} hoogstens={5} leeg={mist.length ? 'Niets gevonden.' : 'Er ligt niets.'} />}
                        {soort === 'zondag' && <Link href="/kantoor/week" className={s.verder}>Zet de week alvast klaar<ChevronRight aria-hidden /></Link>}
                        <Link href="/kantoor/planning" className={s.verder}>Bekijk de week die komt<ChevronRight aria-hidden /></Link>
                    </section>
                )}
            </div>

            {soort === 'maandag' && week && <div className={s.week}>{week}</div>}

            <section className={s.kamers} aria-labelledby="hal-kamers">
                <div className={s.kop}><h2 id="hal-kamers">Kamers</h2><Link href="/kantoor/schermen" className={s.stillink}>Alle schermen<ChevronRight aria-hidden /></Link></div>
                <ul>
                    {KAMERTEGELS.filter((r) => schermenVan(r, opties).length > 0).map((r, i) => {
                        const { lamp, zin } = kamerlamp(r, { soort, vandaag, nu: nu ?? [], rand: randen, kamers, planning });
                        return (
                            <li key={r.id}>
                                <Link href={ruimteHref(r.id)} className={s.kamer} data-lamp={lamp}>
                                    <span className={s.beeld}>
                                        <Image src={`/beeld/voordeur/${r.id}.webp`} alt="" width={720} height={480} unoptimized loading={i < 4 ? 'eager' : 'lazy'} />
                                        {r.pop !== null && <i className={`${s.pop} ${lamp === 'wacht' ? s.roept : ''}`} style={{ '--p': r.pop, '--d': `${(r.pop * 0.37) % 2}s` } as React.CSSProperties} />}
                                    </span>
                                    <span className={s.onder}><strong>{r.naam}</strong><span><i className={s.lamp} />{zin || '\u00a0'}</span></span>
                                </Link>
                            </li>
                        );
                    })}
                </ul>
            </section>
        </div>
    );
}
