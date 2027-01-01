'use client';

/**
 * Het kantoor op de pc: links het penthouse, de planning en de kamers, rechts
 * Mijn lijstje. Naar het ontwerp van Mathijs (HopBites-Kantoor-PC, dec 2026).
 *
 * Zonder database: alles komt binnen als gegevens. De kamers gebruiken
 * dezelfde levende tekening en dezelfde stand als de telefoonversie. Elke knop
 * wijst naar het scherm waar het echte werk gebeurt; hier wordt niets beslist.
 */
import { memo, useMemo, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { ArrowRight, ChevronRight, ChevronDown, Crown, LayoutGrid, List, X } from 'lucide-react';
import Button from '@/components/Button';
import { formatEurInt } from '@/lib/format';
import { KAMERS } from '@/lib/kantoor/hotel/register';
import { teamHref } from '@/lib/kantoor/gebouw';
import { PAND_KAMERS } from '@/lib/kantoor/hotel/pand';
import { ruimteHref } from '@/lib/kantoor/ruimtes';
import type { LijstTaak, Plaatje } from '@/lib/kantoor/hotel/lijst';
import { kamerzin, type HotelStand, type KamerStand, type Status } from '@/lib/kantoor/hotel/stand';
import type { PlanningKeuze } from '@/lib/planning/planning';
import type { PlanningStand } from '@/lib/planning/usePlanning';
import { PandLeven } from '../PandLeven';
import PlanningKamer from './PlanningKamer';
import s from './pc.module.css';

export interface KantoorPcProps {
    /** null = nog aan het laden. */
    stand: HotelStand | null;
    /** Bronnen die niet gelezen konden worden; dan zegt het scherm nooit "niets wacht". */
    mist: string[];
    voornaam: string | null;
    taken: LijstTaak[] | null;
    /** De bestellijst, bovenaan rechts, en wat er in één zin aan de hand is (null = nog niet bekend). */
    bestellingen?: ReactNode;
    bestelzin?: string | null;
    omzet: { vandaag: number; week: number } | null;
    vandaag: string;
    uur: number;
    planning: PlanningStand | null;
    keuze: PlanningKeuze;
    kies: (k: PlanningKeuze) => void;
    voorbeeld?: boolean;
}

const PLAATJES: Plaatje[] = ['krat', 'reken', 'doos', 'brief', 'steekwagen', 'boek'];
const groet = (uur: number) => (uur < 6 ? 'Goedenacht' : uur < 12 ? 'Goedemorgen' : uur < 18 ? 'Goedemiddag' : 'Goedenavond');
const euro = (e: number | null) => e === null ? 'niet te lezen' : `€ ${e.toFixed(2).replace('.', ',')}`;

function Tegel({ plaatje, groot }: { plaatje: Plaatje; groot?: boolean }) {
    return <span aria-hidden className={groot ? s.product : s.object} style={{ backgroundPositionX: `${(PLAATJES.indexOf(plaatje) / (PLAATJES.length - 1)) * 100}%` }} />;
}

/** Een taak is een link naar zijn scherm; een notitie vink je hier af. */
function Taakregel({ t }: { t: LijstTaak }) {
    const inhoud = <><Tegel plaatje={t.plaatje} /><span className={s.regeltekst}><strong>{t.titel}</strong><small>{[t.waar, t.onder].filter(Boolean).join(' · ')}</small></span></>;
    if (t.href) return <Link href={t.href} className={s.regel}>{inhoud}<ChevronRight aria-hidden className={s.pijl} /></Link>;
    return <div className={s.regel}>{inhoud}<Button variant="ghost" className={s.klein} onClick={t.opKlik}>{t.actie}</Button></div>;
}

type Filter = 'alles' | 'wacht_op_jou' | 'bezig' | 'klaar' | 'vast' | 'proef';
const FILTERS: { id: Filter; naam: string }[] = [
    { id: 'alles', naam: 'Alle statussen' }, { id: 'wacht_op_jou', naam: 'Wacht op jou' }, { id: 'bezig', naam: 'Aan het werk' },
    { id: 'klaar', naam: 'Alles klaar' }, { id: 'vast', naam: 'Loopt vast' }, { id: 'proef', naam: 'Proef' },
];
const past = (f: Filter, lamp: Status) => f === 'alles' || lamp === f || (f === 'klaar' && lamp === 'vrij');

/** Vast zolang de kamer niet verandert: anders beginnen de poppetjes bij elke tik opnieuw. */
const Kamerbeeld = memo(function Kamerbeeld({ ks, slug }: { ks: KamerStand | undefined; slug: string }) {
    const stand = useMemo(() => ({ kamers: ks ? [ks] : [] }), [ks]);
    return <PandLeven stand={stand} slug={slug} kaart className={s.doek} />;
});

function Kamers({ stand, filter, lijst, vb }: { stand: HotelStand; filter: Filter; lijst: boolean; vb: string }) {
    const st = new Map<string, KamerStand>(stand.kamers.map((k) => [k.slug, k]));
    const kamers = PAND_KAMERS.filter((k) => k.slug !== 'penthouse').map(({ slug }) => {
        const ks = st.get(slug);
        return {
            slug, ks, lamp: ks?.lampje ?? 'vrij' as Status,
            naam: KAMERS.find((k) => k.slug === slug)?.naam ?? 'Bibliotheek',
            zin: slug === 'bibliotheek' ? 'Jouw regels' : slug === 'onderhoud' && ks?.lampje !== 'vast' ? `AI vandaag ${euro(stand.kelder.vandaagEur)}` : ks ? kamerzin(ks) : 'Rustig',
        };
    }).filter((k) => past(filter, k.lamp) || (filter === 'wacht_op_jou' && k.ks?.bord.some((r) => r.status === 'wacht_op_jou')));
    if (!kamers.length) return <p className={s.leeg}>Geen kamers met deze status.</p>;
    return (
        <ul className={`${s.kamers} ${lijst ? s.alslijst : ''}`}>
            {kamers.map((k) => (
                <li key={k.slug}>
                    <Link href={k.slug === 'bibliotheek' ? `${ruimteHref('bibliotheek')}${vb ? '?voorbeeld=1' : ''}` : teamHref(k.slug, !!vb)} className={s.kamer} data-status={k.lamp}>
                        <span className={s.beeld}><Kamerbeeld ks={k.ks} slug={k.slug} /></span>
                        <span className={s.kamervoet}>
                            <span>
                                <strong>{k.naam}</strong>
                                <span className={s.status}><i className={s.stip} data-status={k.slug === 'bibliotheek' ? 'vrij' : k.lamp} />{k.zin}</span>
                            </span>
                            <ChevronRight aria-hidden />
                        </span>
                    </Link>
                </li>
            ))}
        </ul>
    );
}

export default function KantoorPc(p: KantoorPcProps) {
    const [filter, setFilter] = useState<Filter>('alles');
    const [lijst, setLijst] = useState(false);
    const [venster, setVenster] = useState<'taken' | 'activiteit' | 'bijgebouw'>('taken');
    const dlg = useRef<HTMLDialogElement>(null);
    const open = (v: typeof venster) => { setVenster(v); dlg.current?.showModal(); };

    const vb = p.voorbeeld ? '?voorbeeld=1' : '';
    const taken = p.taken ?? [];
    const n = taken.length;
    const eerst = taken[0];
    /* Onder de bestellijst is het lijstje kort: alleen regels, geen groot eerste blok. */
    const kort = Boolean(p.bestellingen);
    const onzeker = p.mist.length > 0;
    const uit = p.stand ? KAMERS.filter((k) => !PAND_KAMERS.some((x) => x.slug === k.slug)) : [];
    const activiteit = (p.stand?.kamers ?? []).flatMap((k) => k.bord.map((r) => ({ ...r, kamer: KAMERS.find((x) => x.slug === k.slug)?.naam ?? '' })))
        .sort((a, b) => b.wanneer.localeCompare(a.wanneer)).slice(0, 30);

    return (
        <div className={s.pagina} data-kantoor>
            <h1 className="sr-only">Het kantoor</h1>
            {p.voorbeeld && <p className={s.voorbeeld}>Dit is voorbeelddata. Niets hiervan is echt gebeurd. <Link href="/kantoor">Echte stand</Link></p>}
            <div className={s.raster}>
                <div className={s.links}>
                    <div className={s.boven}>
                        <section className={s.penthouse} aria-label="Penthouse">
                            <span className={s.penthousebeeld} aria-hidden />
                            <div className={s.eyebrow}><Crown aria-hidden />Penthouse</div>
                            <p className={s.groet}>{groet(p.uur)}{p.voornaam ? `, ${p.voornaam}` : ''}</p>
                            <p className={s.zin}>{p.bestelzin ? p.bestelzin : p.taken === null ? 'Even kijken wat er op je wacht…' : n === 0 ? (onzeker ? 'Niet alles kon geladen worden.' : 'Niets wacht op je.') : n === 1 ? '1 taak wacht op je.' : `${n} taken wachten op je.`}</p>
                            {p.omzet && <p className={s.omzet}>Omzet vandaag <b>{formatEurInt(p.omzet.vandaag / 100)}</b> · week <b>{formatEurInt(p.omzet.week / 100)}</b></p>}
                            <Link href="/vandaag" className={s.primair}>Open penthouse<ArrowRight aria-hidden /></Link>
                        </section>
                        <PlanningKamer keuze={p.keuze} kies={p.kies} stand={p.planning} vandaag={p.vandaag} zonderAfhalen={Boolean(p.bestellingen)} />
                    </div>

                    <div className={s.tussen}>
                        <h2>Kamers</h2>
                        <div className={s.acties}>
                            <label className={s.kiezer}>
                                <span>{FILTERS.find((f) => f.id === filter)!.naam}</span><ChevronDown aria-hidden />
                                <select aria-label="Filter kamers" value={filter} onChange={(e) => setFilter(e.target.value as Filter)}>
                                    {FILTERS.map((f) => <option key={f.id} value={f.id}>{f.naam}</option>)}
                                </select>
                            </label>
                            <div className={s.wissel}>
                                <Button variant="ghost" className={s.wisselknop} aria-label="Tegels" aria-pressed={!lijst} onClick={() => setLijst(false)} icon={<LayoutGrid />} />
                                <Button variant="ghost" className={s.wisselknop} aria-label="Lijst" aria-pressed={lijst} onClick={() => setLijst(true)} icon={<List />} />
                            </div>
                        </div>
                    </div>
                    {p.stand ? <Kamers stand={p.stand} filter={filter} lijst={lijst} vb={vb} />
                        : <p className={s.leeg}>{onzeker ? 'De kamers konden niet geladen worden. Ververs de pagina.' : 'Kamers laden…'}</p>}
                </div>

                <div className={p.bestellingen ? s.zijkolom : s.zijalleen}>
                {p.bestellingen && <div className={s.bestelpaneel}>{p.bestellingen}</div>}
                <aside className={s.zij} aria-label="Mijn lijstje">
                    <div className={s.zijkop}><List aria-hidden /><h2>Mijn lijstje</h2>{p.taken && (n > 0 || !onzeker) && <span className={s.teller}>{n}</span>}</div>
                    {onzeker && <p className={s.mist} role="alert">Kon niet laden: {p.mist.join(', ')}. Er kan meer op je wachten.</p>}
                    {p.taken === null ? <p className={s.leeg}>Laden…</p> : !eerst ? (onzeker ? null : <p className={s.leeg}>Alles is klaar. Er wacht niets op je.</p>) : (
                        <>
                            {!kort && <div className={s.eerst}>
                                <div className={s.eyebrow}>Eerst dit</div>
                                <div className={s.eerstrij}>
                                    <Tegel plaatje={eerst.plaatje} groot />
                                    <div>
                                        <h3>{eerst.titel}</h3>
                                        <p>{eerst.waar}</p>
                                        {eerst.onder && <small>{eerst.onder}</small>}
                                    </div>
                                </div>
                                {eerst.href ? <Link href={eerst.href} className={s.primair}>{eerst.actie}<ArrowRight aria-hidden /></Link>
                                    : <Button className={s.primair} onClick={eerst.opKlik}>{eerst.actie}</Button>}
                            </div>}
                            {!kort && n > 1 && <h3 className={s.volgende}>Daarna</h3>}
                            <div className={s.regels}>{(kort ? taken.slice(0, 5) : taken.slice(1, 5)).map((t) => <Taakregel key={t.id} t={t} />)}</div>
                            {n > 5 && <Button variant="ghost" className={s.alles} onClick={() => open('taken')}>Alle {n} taken bekijken<ArrowRight aria-hidden /></Button>}
                        </>
                    )}
                </aside>
                </div>
            </div>

            <footer className={s.voet}>
                <Button variant="ghost" className={s.voetknop} onClick={() => open('activiteit')}>Activiteit</Button>
                {uit.length > 0 && <Button variant="ghost" className={s.voetknop} onClick={() => open('bijgebouw')}>Bijgebouw · {uit.length} kamers</Button>}
                {!p.voorbeeld && <Link href="/kantoor/werkdag">Mijn werkdag</Link>}
                {p.stand && <Link href={teamHref('onderhoud', !!vb)}>AI vandaag {euro(p.stand.kelder.vandaagEur)}</Link>}
            </footer>

            <dialog ref={dlg} className={s.venster} aria-labelledby="kantoor-venster" onClick={(e) => { if (e.target === dlg.current) dlg.current?.close(); }}>
                <div className={s.vensterkop}>
                    <h2 id="kantoor-venster">{venster === 'taken' ? `Mijn lijstje · ${n}` : venster === 'activiteit' ? 'Activiteit' : 'Bijgebouw'}</h2>
                    <Button variant="ghost" className={s.sluit} aria-label="Sluiten" onClick={() => dlg.current?.close()} icon={<X />} />
                </div>
                <div className={s.vensterinhoud}>
                    {venster === 'taken' && taken.map((t) => <Taakregel key={t.id} t={t} />)}
                    {venster === 'activiteit' && (activiteit.length ? activiteit.map((r) => (
                        <div key={`${r.kamer}-${r.id}`} className={s.log}>
                            <small>{new Date(r.wanneer).toLocaleString('nl-NL', { timeZone: 'Europe/Amsterdam', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} · {r.kamer}</small>
                            <span><i className={s.stip} data-status={r.status} />{r.onderwerp}</span>
                        </div>
                    )) : <p className={s.leeg}>Nog niets gebeurd de laatste dertig dagen.</p>)}
                    {venster === 'bijgebouw' && uit.map((k) => (
                        <Link key={k.slug} href={teamHref(k.slug, !!vb)} className={s.regel}>
                            <span className={s.regeltekst}><strong>{k.naam}</strong><small>{p.stand?.kamers.find((x) => x.slug === k.slug)?.open ? 'Staat aan' : 'Klaar, staat uit'}</small></span>
                            <ChevronRight aria-hidden className={s.pijl} />
                        </Link>
                    ))}
                </div>
            </dialog>
        </div>
    );
}
