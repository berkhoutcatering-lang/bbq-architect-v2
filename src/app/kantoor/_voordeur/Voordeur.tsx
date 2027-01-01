'use client';

/**
 * De voordeur van BBQ Architect: het beginscherm op pc en telefoon.
 *
 * Van boven naar beneden: wie je bent en wat er speelt, de lampjes van het
 * gebouw (telefoon), de vaste deuren, de bestellingen van klanten, wat vandaag
 * moet (op zondag en maandag de randzaken) en het gebouw zelf. Alleen beeld: alles komt als eigenschap binnen,
 * zodat het proefscherm hem zonder database kan tonen.
 */
import { NIET_VOOR_JOU } from '@/lib/kantoor/gebouw';
import type { ReactNode } from 'react';
import Link from 'next/link';
import { ChevronDown, ChevronRight } from 'lucide-react';
import Button from '@/components/Button';
import { DEURICOON } from '@/components/kantoor/deuricoon';
import Gebouw, { Strook } from '@/components/kantoor/Gebouw';
import Vraagbalk from '@/components/kantoor/Vraagbalk';
import type { Bijlage } from '@/app/souschef/_lib/useSouschef';
import type { Bestellijst } from '@/lib/bestellingen/bestellijst';
import { soortDag } from '@/lib/kantoor/dagsoort';
import type { Cel } from '@/lib/kantoor/gebouw';
import type { Deur } from '@/lib/kantoor/useVoordeur';
import { bewaard, dagLijn, groet, halzin, herinneringZin, isHerinnering, type DeurId, type HalTaak, type WeekTelling } from '@/lib/kantoor/voordeur';
import type { PlanningDag, PlanningRegel } from '@/lib/planning/planning';
import Randlijst from './Randlijst';
import Regel from './Regel';
import s from './voordeur.module.css';

export interface VoordeurProps {
    vandaag: string;
    /** "11:20" */
    klok: string;
    voornaam: string | null;
    /** Eén regel over vannacht. */
    nacht: string | null;
    lijst: Bestellijst | null;
    bestellingen: ReactNode;
    /** null = nog aan het laden. */
    nu: HalTaak[] | null;
    /** Zolang `nu` nog laadt: wat er al wel gelezen is. */
    alvast?: HalTaak[];
    rand: HalTaak[] | null;
    /** Alles wat nu op je wacht, met de bestellingen erbij. */
    totaal: number;
    planning: PlanningDag[] | null;
    feiten: Record<DeurId, string>;
    deuren: Deur[];
    cellen: Cel[];
    /** Wat niet gelezen kon worden. */
    mist: string[];
    /** Een medewerker krijgt niet te zien wat op de eigenaar wacht; dan ook niet zeggen dat er niets ligt. */
    medewerker?: boolean;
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

export default function Voordeur({ vandaag, klok, voornaam, nacht, lijst, bestellingen, nu, alvast, rand, totaal, planning, feiten, deuren, cellen, mist, medewerker, acties, week, telling, klusKlaar, vraag }: VoordeurProps) {
    const soort = soortDag(vandaag);
    const laadt = nu === null || rand === null;
    const wacht = nu ?? alvast ?? [];
    const herinneringen = wacht.filter(isHerinnering);
    const aanmaningen = herinneringen.map((t) => <Regel key={t.id} r={{ id: t.id, tijd: '', titel: t.titel, onder: t.onder, klaar: false, href: t.href }} />);
    const lijn = dagLijn(planning?.find((d) => d.dag === vandaag), wacht.filter((t) => !isHerinnering(t)), klok, klusKlaar);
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
            {!leeg && (laadt || !planning) && <p className={s.leeg}>De rest laadt nog…</p>}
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
                    <p className={s.zin}>{laadt ? '\u00a0' : halzin({ soort, vandaag, lijst, nu: nu!.length, totaal, rand: randen.length, onzeker: mist.length > 0 || !!medewerker, week: telling })}</p>
                    {nacht && <p className={s.nacht}>{nacht}</p>}
                </div>
                {vraag && (
                    <div className={s.vraag}>
                        <Vraagbalk onStuur={vraag.stuur} />
                        <div className={s.chips}>{vraag.voorbeelden.map((v) => <Button key={v} variant="ghost" className={s.chip} onClick={() => vraag.stuur(v)}>{v}</Button>)}</div>
                    </div>
                )}
            </section>

            <div className={s.strook}><Strook cellen={cellen} /></div>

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
                <section className={s.lijstje}>{bestellingen}</section>
                {herinneringen.length === 1 && <ul className={`${s.lijstje} ${s.herinnering}`}>{aanmaningen}</ul>}
                {herinneringen.length > 1 && (
                    <details className={`${s.lijstje} ${s.herinnering}`}>
                        <summary><span><strong>{herinneringZin(herinneringen)}</strong><small>van {herinneringen.length} afzenders</small></span><ChevronDown aria-hidden /></summary>
                        <ul>{aanmaningen}</ul>
                    </details>
                )}
                {(soort === 'werk' || dringend) && dagpaneel}
                {soort !== 'werk' && (
                    <section className={`${s.lijstje} ${s.randen}`} aria-labelledby="hal-rand">
                        <h2 id="hal-rand">Randzaken{randen.length > 0 && <b>{randen.length}</b>}</h2>
                        {laadt ? <p className={s.leeg}>Laden…</p> : <Randlijst taken={randen} hoogstens={5} leeg={mist.length ? 'Niets gevonden.' : medewerker ? NIET_VOOR_JOU : 'Er ligt niets.'} />}
                        {soort === 'zondag' && <Link href="/kantoor/week" className={s.verder}>Zet de week alvast klaar<ChevronRight aria-hidden /></Link>}
                        <Link href="/kantoor/planning" className={s.verder}>Bekijk de week die komt<ChevronRight aria-hidden /></Link>
                    </section>
                )}
            </div>

            {soort === 'maandag' && week && <div className={s.week}>{week}</div>}

            <section className={s.kamers} aria-labelledby="hal-kamers">
                <div className={s.loopmee}>
                    <div className={s.kop}><h2 id="hal-kamers">Kamers</h2><Link href="/kantoor/schermen" className={s.stillink}>Alle schermen<ChevronRight aria-hidden /></Link></div>
                    <Gebouw cellen={cellen} />
                </div>
            </section>
        </div>
    );
}
