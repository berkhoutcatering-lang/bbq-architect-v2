'use client';

/** De mensen van een kamer: in de tekening, op het bord en in de lijst. Overal hetzelfde gezicht; aantikken opent hun kaart. Alleen lezen. */
import { useState } from 'react';
import { Hand } from 'lucide-react';
import '@/styles/menu-hub.css';
import Drawer from '@/app/verkoop/webshop/_components/Drawer';
import Button from '@/components/Button';
import { Poppetje } from '@/components/kantoor/Gebouw';
import { Lijst, Rij } from '@/components/werkblad/Werkblad';
import { formatEur } from '@/lib/format';
import { STATUS_WOORD } from '@/lib/kantoor/hotel/taal';
import type { KamerStand, PoppetjeStand } from '@/lib/kantoor/hotel/stand';
import { GEBOUWD, type Kamer } from '@/lib/kantoor/hotel/register';
import { bordVan, isDeur, personen, type Persoon } from '@/lib/kantoor/team';
import type { ZichtbaarheidOpties } from '@/lib/navigation';
import s from './ruimte.module.css';

const HOOGSTENS = 5;
const AKKOORD = ['Niets: het blijft binnen het kantoor', 'Eén keuze op je ochtendlijstje', 'Jouw ja, per stuk', 'Dit doe jij altijd zelf'];

function wanneer(iso: string): string {
    return new Date(iso).toLocaleString('nl-NL', { timeZone: 'Europe/Amsterdam', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}
const toon = (st: Pick<PoppetjeStand, 'status' | 'oud'>) => (st.oud ? 'oud' : st.status);
const woord = (st: Pick<PoppetjeStand, 'status' | 'oud'>) => (st.oud ? 'Oude fout' : STATUS_WOORD[st.status]);

/** Iemand in de tekening. Hij beweegt als hij werkt, en steekt zijn hand op als hij jou nodig heeft. */
export function Figuur({ p, kies }: { p: Persoon; kies: (p: Persoon) => void }) {
    const stand = p.stand!, wacht = stand.status === 'wacht_op_jou', vast = stand.status === 'vast' && !stand.oud;
    return (
        <Button variant="ghost" type="button" className={s.figuur} onClick={() => kies(p)} aria-label={`${p.naam}: ${woord(stand)}`}>
            {(wacht || vast) && <i className={s.teken} data-toon={stand.status} aria-hidden>{wacht ? <Hand /> : '!'}</i>}
            <Poppetje wie={p.gezicht} actief={stand.status === 'bezig' || wacht} className={s.mens} />
        </Button>
    );
}

export function Team({ teams, stand, opties, kies }: { teams: Kamer[]; stand: KamerStand[] | null; opties: ZichtbaarheidOpties; kies: (p: Persoon) => void }) {
    const [alles, setAlles] = useState(false);
    const bord = bordVan(teams, stand), meer = teams.length > 1;
    const standVan = (t: Kamer) => stand?.find((k) => k.slug === t.slug) ?? null;
    return (
        <div id="team" className={s.team}>
            {stand && (
                <Lijst kop="Wat het team deed">
                    {bord.length === 0 && <p className={s.jij}>Nog niets. Zodra het team iets doet, zie je het hier.</p>}
                    {(alles ? bord : bord.slice(0, HOOGSTENS)).map((r) => (
                        <Rij key={`${r.team}:${r.id}`} voor={<i className={s.stip} data-toon={toon(r)} />} titel={r.onderwerp}
                            sub={[r.status === 'vrij' ? 'Nog aan de beurt' : woord(r), r.mail, r.wieNaam, meer && r.team, wanneer(r.wanneer)].filter(Boolean).join(' · ')} href={r.href && isDeur(r.href, opties) ? r.href : undefined} />
                    ))}
                    {bord.length > HOOGSTENS && <Button variant="ghost" type="button" className={s.uitklap} aria-expanded={alles} onClick={() => setAlles(!alles)}>{alles ? 'Toon minder' : `Toon nog ${bord.length - HOOGSTENS}`}</Button>}
                </Lijst>
            )}
            <Lijst kop="Wie werkt hier">
                {teams.map((t) => {
                    const st = standVan(t);
                    return (
                        <div key={t.slug} className={s.ploeg}>
                            {meer && <h3>{t.naam}</h3>}
                            {st && !st.open && <p className={s.jij}>{st.gebouwd ? `Staat uit. ${GEBOUWD[t.slug] ?? ''}` : 'Dit team begint later.'}</p>}
                            <ul className={s.mensen} data-uit={(st && !st.open) || undefined}>
                                {personen(t, st).map((p) => (
                                    <li key={p.sleutel}>
                                        <Button variant="ghost" type="button" className={s.persoon} onClick={() => kies(p)}>
                                            <span className={s.rij}><span className={s.gezicht}><Poppetje wie={p.gezicht} className={s.portret} /></span>
                                            <span><strong>{p.naam}{p.stand && p.stand.status !== 'vrij' && <i className={s.stip} data-toon={toon(p.stand)} title={woord(p.stand)} />}</strong>{!(st && !st.open) && <small>{p.klus}</small>}</span></span>
                                        </Button>
                                    </li>
                                ))}
                            </ul>
                        </div>
                    );
                })}
            </Lijst>
        </div>
    );
}

export function Kaart({ p, sluit }: { p: Persoon; sluit: () => void }) {
    const a = p.soort === 'agent' ? p.team.agents.find((x) => p.sleutel.endsWith(`:${x.id}`)) : undefined;
    const st = p.stand;
    const velden: [string, string][] = a
        ? [['Werkt met', a.soort], ['Pogingen', a.pogingen], ['Kosten', a.kosten], ['Bij twijfel', a.bijTwijfel], ['Nodig van jou', AKKOORD[a.akkoord]]]
        : p.soort === 'manager' ? [['Werkt met', 'Software'], ['Volgorde', p.team.managerVolgorde || 'Nog niet vastgelegd'], ['Bij twijfel', 'Dan komt het bij jou. Hij beslist nooit zelf.']]
        : [['Werkt met', p.team.reviewer.soort]];
    return (
        <Drawer title={p.naam} subtitle={p.team.naam} onClose={sluit} width={460}>
            <div className={s.kaart}>
                <div className={s.kaartkop}>
                    <span className={s.gezicht}><Poppetje wie={p.gezicht} className={s.portret} /></span>
                    <p>{p.klus}</p>
                </div>
                {st && (
                    <p className={s.nu}><i className={s.stip} data-toon={toon(st)} /><span>{!(st.status === 'vrij' && st.zin) && <strong>{woord(st)}{st.zin && ' · '}</strong>}{st.zin}
                        {(st.wanneer || st.kostenCents > 0) && <small>{[st.wanneer && `Laatst: ${wanneer(st.wanneer)}`, st.kostenCents > 0 && `kostte ${formatEur(st.kostenCents / 100)}`].filter(Boolean).join(', ')}</small>}</span></p>
                )}
                <dl>{velden.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
                {p.soort === 'controleur' && <><h3>Kijkt naar</h3><ul>{p.team.reviewer.checks.map((c) => <li key={c}>{c}</li>)}</ul></>}
            </div>
        </Drawer>
    );
}
