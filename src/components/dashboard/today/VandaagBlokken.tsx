'use client';

import { openKassadagZin, type OpenKassadag } from '@/lib/toonbank/verkoopdag';
import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import Button from '@/components/Button';
import { formatEurInt } from '@/lib/format';
import { URGENTIE_KLEUR, type Taak } from '@/lib/today/taken-samenvoegen';
import type { OmzetDeel, OmzetOverzicht, PlanDag } from '@/lib/today/vandaagBlokken';
import { bestellingHref } from '@/lib/winkel/bestellingLink';
import { kiloTekst, type DagOverzicht } from '@/lib/speedy/rekenen';

/**
 * De blokken van Vandaag: omzet, prio en planning. Getallen en korte regels,
 * geen uitleg. Alleen themakleuren.
 */

const euro = (cents: number) => formatEurInt(cents / 100);
const DAG_KORT = ['zo', 'ma', 'di', 'wo', 'do', 'vr', 'za'];
const MAAND_KORT = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
const middag = (dag: string) => new Date(`${dag}T12:00:00Z`);

function Klein({ kop, deel }: { kop: string; deel: OmzetDeel | null }) {
    return (
        <div className="vd-omzet-klein">
            <span className="vd-blokkop">{kop}</span>
            <b>{deel ? euro(deel.cents) : '—'}</b>
        </div>
    );
}

/** Omzet van vandaag groot, daarnaast gisteren, de week en de maand, en zeven dagen als staafjes. */
export function OmzetBlok({ omzet, geladen, openKassadag }: { omzet: OmzetOverzicht | null; geladen: boolean; openKassadag?: OpenKassadag | null }) {
    const hoogste = Math.max(1, ...(omzet?.dagen ?? []).map((d) => d.cents));
    const v = omzet?.vandaag ?? null;
    return (
        <section className="vd-blok vd-omzet" aria-label="Omzet">
            <div className="vd-omzet-groot">
                <span className="vd-blokkop">Omzet vandaag</span>
                <div className="vd-getal vd-getal-groot">{v ? euro(v.cents) : '—'}</div>
                <span className="vd-sub">
                    {v
                        ? `${v.bonnen} ${v.bonnen === 1 ? 'bon' : 'bonnen'} aan de kassa${v.onlineCents > 0 ? ` · ${euro(v.onlineCents)} online` : ''}`
                        : geladen ? 'De kassa kon niet geladen worden.' : 'Laden…'}
                </span>
            </div>
            <div className="vd-omzet-rij">
                <Klein kop="Gisteren" deel={omzet?.gisteren ?? null} />
                <Klein kop="Deze week" deel={omzet?.week ?? null} />
                <Klein kop="Deze maand" deel={omzet?.maand ?? null} />
            </div>
            <div className="vd-staven" role="img" aria-label={omzet ? `Omzet per dag, de laatste zeven dagen: ${omzet.dagen.map((d) => `${DAG_KORT[middag(d.dag).getUTCDay()]} ${euro(d.cents)}`).join(', ')}` : 'Omzet per dag'}>
                {(omzet?.dagen ?? []).map((d, i, alle) => (
                    <div key={d.dag} className="vd-staaf" title={`${DAG_KORT[middag(d.dag).getUTCDay()]} ${middag(d.dag).getUTCDate()} ${MAAND_KORT[middag(d.dag).getUTCMonth()]}: ${euro(d.cents)}`}>
                        <span className="vd-staaf-spoor"><span className={`vd-staaf-balk${i === alle.length - 1 ? ' vd-staaf-nu' : ''}`} style={{ height: `${Math.round((d.cents / hoogste) * 100)}%` }} /></span>
                        <small>{DAG_KORT[middag(d.dag).getUTCDay()]}</small>
                    </div>
                ))}
            </div>
            {openKassadag && <p className="vd-sub" role="status" style={{ gridColumn: '1 / -1', margin: 0, color: 'var(--status-warning-text)' }}>{openKassadagZin(openKassadag)}</p>}
            <Link href="/verkoop/toonbank" className="vd-omzet-link" aria-label="Naar de kassabonnen"><ChevronRight size={16} aria-hidden="true" /></Link>
        </section>
    );
}

/** Wat nu of vandaag moet: één regel en één knop per ding. */
export function PrioBlok({ taken, meer, geladen }: { taken: Taak[]; meer: number; geladen: boolean }) {
    return (
        <section className="vd-blok" aria-label="Prio">
            <div className="vd-blokkop"><span>Prio</span>{taken.length + meer > 0 && <b className="vd-teller">{taken.length + meer}</b>}</div>
            {taken.length === 0 ? (
                <div className="vd-sub vd-groot">{geladen ? 'Niets dringends.' : 'Laden…'}</div>
            ) : (
                <ol className="vd-prio">
                    {taken.map((t) => (
                        <li key={t.id}>
                            <span className="vd-stip" style={{ background: URGENTIE_KLEUR[t.urgentie] }} aria-hidden="true" />
                            <span className="vd-prio-tekst">
                                <b>{t.titel}</b>
                                {(t.tijd || t.detail) && <span className="vd-sub">{[t.tijd, t.detail].filter(Boolean).join(' · ')}</span>}
                            </span>
                            {t.opKlik
                                ? <Button variant="ghost" size="sm" onClick={t.opKlik}>{t.actie}</Button>
                                : <Link href={t.href} className="btn btn-ghost btn-sm">{t.actie}</Link>}
                        </li>
                    ))}
                </ol>
            )}
            <Link href="/vandaag-oud" className="vd-meer">{meer > 0 ? `Nog ${meer} dringend · hele lijst` : 'Hele takenlijst'}</Link>
        </section>
    );
}

function dagLabel(dag: string, vandaag: string): string {
    const over = Math.round((middag(dag).getTime() - middag(vandaag).getTime()) / 86_400_000);
    return over === 0 ? 'Vandaag' : over === 1 ? 'Morgen' : `Over ${over} dagen`;
}

/** Zoveel dagen en zoveel afhalers per dag passen in het blok; de rest staat in de agenda. */
const MAX_DAGEN = 6;
const MAX_AFHALERS = 4;

/** Vandaag en de eerstvolgende dagen waarop iets staat: wie haalt wat op, welke klus. */
export function PlanningBlok({ dagen, vandaag, geladen }: { dagen: PlanDag[] | null; vandaag: string; geladen: boolean }) {
    return (
        <section className="vd-blok" aria-label="Planning">
            <div className="vd-blokkop"><span>Planning</span><Link href="/agenda" className="vd-koplink">Agenda</Link></div>
            {!dagen ? (
                <div className="vd-sub vd-groot">{geladen ? 'De planning kon niet geladen worden.' : 'Laden…'}</div>
            ) : (
                <ol className="vd-plan">
                    {dagen.slice(0, MAX_DAGEN).map((d) => {
                        const datum = middag(d.dag);
                        const leeg = d.afhalen.length === 0 && d.klussen.length === 0;
                        const open = d.afhalen.filter((a) => !a.opgehaald).length;
                        return (
                            <li key={d.dag} className={leeg ? 'vd-plan-leeg' : undefined}>
                                <span className="vd-datumtegel vd-datumtegel-klein" aria-hidden="true">
                                    <small>{DAG_KORT[datum.getUTCDay()]}</small>
                                    <b>{datum.getUTCDate()}</b>
                                </span>
                                <div className="vd-plan-dag">
                                    <span className="vd-blokkop">
                                        {dagLabel(d.dag, vandaag)}
                                        {d.afhalen.length > 0 && (open > 0 ? ` · ${open} afhalen` : ' · alles opgehaald')}
                                    </span>
                                    {leeg && <span className="vd-sub">Niets gepland.</span>}
                                    {d.klussen.map((k) => (
                                        <Link key={`k${k.id}`} href={`/events/${k.id}`} className="vd-plan-rij">
                                            <b>{k.name || 'Klus'}</b>
                                            <span>{[k.start_time?.slice(0, 5), k.guests ? `${k.guests} gasten` : null, k.location].filter(Boolean).join(' · ')}</span>
                                        </Link>
                                    ))}
                                    {d.afhalen.slice(0, MAX_AFHALERS).map((a) => (
                                        <Link key={a.orderId} href={bestellingHref(a.nummer)} className={`vd-plan-rij${a.opgehaald ? ' vd-plan-klaar' : ''}`}>
                                            <b>{a.naam}</b>
                                            <span>{a.opgehaald ? 'opgehaald' : a.wat}</span>
                                        </Link>
                                    ))}
                                    {d.afhalen.length > MAX_AFHALERS && <span className="vd-sub">en nog {d.afhalen.length - MAX_AFHALERS}</span>}
                                </div>
                            </li>
                        );
                    })}
                </ol>
            )}
        </section>
    );
}

/** Zoveel producten passen in het blok; de rest staat in het dagplan zelf. */
const MAX_MAKEN = 6;

/**
 * Het dagplan van het Speedy System: wat er vandaag gemaakt wordt (wat nog
 * moet bovenaan) en wat er uit de vriezer moet voor morgen. Staat er alleen
 * als er iets gepland is. Aftikken doe je in het dagplan zelf.
 */
export function SpeedyBlok({ dag }: { dag: DagOverzicht }) {
    const nog = dag.makenStuks - dag.makenGemaakt;
    return (
        <section className="vd-blok" aria-label="Dagplan vlees">
            <div className="vd-blokkop"><span>Dagplan vlees</span><Link href="/winkel/speedy?tab=plan" className="vd-koplink">{dag.maken.length > 0 ? 'Aftikken' : 'Dagplan'}</Link></div>
            <div className="vd-speedy">
                <div>
                    <span className="vd-blokkop">
                        Vandaag maken{dag.maken.length > 0 && (nog > 0 ? ` · nog ${nog} van ${dag.makenStuks}` : ` · alle ${dag.makenStuks} klaar`)}
                    </span>
                    {dag.maken.length === 0 && <span className="vd-sub">Niets gepland.</span>}
                    {dag.maken.slice(0, MAX_MAKEN).map((r) => (
                        <Link key={r.plan_id} href="/winkel/speedy?tab=plan" className={`vd-plan-rij${r.klaar ? ' vd-plan-klaar' : ''}`}>
                            <b>{r.naam}</b>
                            <span>{r.klaar ? `${r.stuks} klaar` : r.gemaakt > 0 ? `${r.gemaakt} van ${r.stuks}` : `${r.stuks} stuks`}</span>
                        </Link>
                    ))}
                    {dag.maken.length > MAX_MAKEN && <span className="vd-sub">en nog {dag.maken.length - MAX_MAKEN}</span>}
                </div>
                <div>
                    <span className="vd-blokkop">Uit de vriezer voor morgen{dag.morgenStuks > 0 && ` · ${dag.morgenStuks} stuks`}</span>
                    {dag.uitVriezer.length === 0 && <span className="vd-sub">Voor morgen staat niets gepland.</span>}
                    {dag.uitVriezer.map((g) => (
                        <div key={g.grondstof_id} className="vd-plan-rij">
                            <b>{g.naam}</b>
                            <span>{kiloTekst(g.kg)}</span>
                        </div>
                    ))}
                </div>
            </div>
        </section>
    );
}

/** Kleine tellers onder de kop: één getal per stapel werk, met een klik erheen. */
export function Tellers({ items }: { items: { naam: string; waarde: string | null; href: string; let?: boolean }[] }) {
    return (
        <nav className="vd-chips vd-tellers" aria-label="Tellers">
            {items.map((t) => (
                <Link key={t.naam} href={t.href} className="vd-chip">
                    {t.naam} <b className={t.let ? 'vd-let' : undefined}>{t.waarde ?? '—'}</b>
                </Link>
            ))}
        </nav>
    );
}
