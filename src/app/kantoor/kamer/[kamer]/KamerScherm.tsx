'use client';

/**
 * Eén kamer van het kantoor, schuin van boven: de manager bij zijn bord, de
 * agents aan hun bureau, de reviewer achter de gouden balie. Tik op een
 * poppetje voor zijn kaart. Onder het beeld: het opdrachtenbord.
 */
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { GEBOUWD, type AgentKaart, type Kamer } from '@/lib/kantoor/hotel/register';
import type { KamerStand, PoppetjeStand, Status } from '@/lib/kantoor/hotel/stand';
import { Blok, Bureau, Inrichting, KLEUR, Poppetje, STATUS_KLEUR, STATUS_WOORD, StatusIcoon, iso, type Iso } from '../../_hotel/teken';
import s from '../../_hotel/hotel.module.css';
import { PandKamerBeeld, heeftPandKamer } from '../../_hotel/Pand';
import { GetekendeKamer, useVerversing } from '../../_hotel/HotelGebouw';
import type { KamerView } from '@/lib/kantoor/hotel/bezetting';
import { naamRegels } from '@/lib/kantoor/hotel/naam';
import Button from '@/components/Button';
import { T } from '@/app/kantoor/_hotel/palet';

type Gekozen = { soort: 'agent'; agent: AgentKaart; stand: PoppetjeStand } | { soort: 'manager' } | { soort: 'reviewer' } | null;

const AKKOORD = ['0 · vrij: intern concept', '1 · lijst: één keuze op je ochtendlijstje', '2 · los: per stuk, met bedrag of ontvanger', '3 · alleen jij'];

function wanneer(iso?: string | null): string {
    if (!iso) return '—';
    const d = new Date(iso);
    return d.toLocaleString('nl-NL', { timeZone: 'Europe/Amsterdam', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

/* Zes bureauplekken in twee rijen; poppetje staat achter het bureau. */
const PLEKKEN: [number, number][] = [[0.45, 1.25], [1.65, 1.25], [2.85, 1.25], [0.45, 2.55], [1.65, 2.55], [2.85, 2.55]];

export default function KamerScherm({ kamer, stand, voorbeeld, view }: { kamer: Kamer; stand: KamerStand; voorbeeld: boolean; view?: KamerView }) {
    useVerversing(Boolean(view) && !voorbeeld);
    const [gekozen, kies] = useState<Gekozen>(null);
    useEffect(() => {
        if (!gekozen) return;
        const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') kies(null); };
        window.addEventListener('keydown', esc);
        return () => window.removeEventListener('keydown', esc);
    }, [gekozen]);

    const g: Iso = { ox: 180, oy: 70, w: 80, h: 40 };
    const hoek = (i: number, j: number) => iso(g, i, j);
    const top = hoek(0, 0), rechts = hoek(4, 0), onder = hoek(4, 4), links = hoek(0, 4);
    const MUUR = 66;
    const tik = (kiezen: Gekozen, label: string) => ({
        role: 'button' as const,
        tabIndex: 0,
        className: s.tik,
        'aria-label': label,
        onClick: () => kies(kiezen),
        onKeyDown: (e: React.KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); kies(kiezen); } },
    });

    /* Tekenvolgorde: van achter naar voor. */
    const plekken = kamer.agents.map((a, n) => ({ a, st: stand.agents[n], p: PLEKKEN[n] }));
    const vb = voorbeeld ? '?voorbeeld=1' : '';

    return (
        <main className={s.pagina}>
            <header className={s.kop}>
                <Link href={`/kantoor${vb}`} className={s.terug}>← HET HOTEL</Link>
                <h1 className={s.titel}>{kamer.naam.toUpperCase()}</h1>
                <p className={s.zin}>{kamer.intro}</p>
                {voorbeeld && <p className={s.melding}>Dit is voorbeelddata. Niets hiervan is echt gebeurd.</p>}
                {!stand.open && <p className={s.melding}>{stand.gebouwd && GEBOUWD[kamer.slug] ? `Gebouwd, staat uit (fase ${kamer.fase}). ${GEBOUWD[kamer.slug]}` : `Deze kamer gaat open in fase ${kamer.fase}. De poppetjes staan al klaar; ze werken nog niet.`}</p>}
            </header>

            {view ? <GetekendeKamer view={view} /> : heeftPandKamer(kamer.slug) ? (
                <PandKamerBeeld slug={kamer.slug} st={stand} tik={(w) => kies(w.soort === 'agent' ? { soort: 'agent', agent: kamer.agents[w.index], stand: stand.agents[w.index] } : w)} />
            ) : (
                <svg viewBox="0 0 360 248" className={s.kamerbeeld} role="img" aria-label={`${kamer.naam}: kamer met ${kamer.agents.length} agents, manager en reviewer`}>
                    {/* muren */}
                    <polygon points={`${links.x},${links.y} ${top.x},${top.y} ${top.x},${top.y - MUUR} ${links.x},${links.y - MUUR}`} fill={KLEUR.muurZij} />
                    <polygon points={`${top.x},${top.y} ${rechts.x},${rechts.y} ${rechts.x},${rechts.y - MUUR} ${top.x},${top.y - MUUR}`} fill={KLEUR.muur} />
                    <line x1={top.x} y1={top.y} x2={top.x} y2={top.y - MUUR} stroke={T.t141311} />
                    {/* plint in goud */}
                    <polyline points={`${links.x},${links.y - 3} ${top.x},${top.y - 3} ${rechts.x},${rechts.y - 3}`} fill="none" stroke={KLEUR.goudAntiek} strokeWidth={2} />
                    {/* vloer: olijfgroen tapijt */}
                    <polygon points={`${top.x},${top.y} ${rechts.x},${rechts.y} ${onder.x},${onder.y} ${links.x},${links.y}`} fill={stand.open ? KLEUR.olijf : T.t2c2b27} />
                    <polygon points={`${hoek(0.3, 0.3).x},${hoek(0.3, 0.3).y} ${hoek(3.7, 0.3).x},${hoek(3.7, 0.3).y} ${hoek(3.7, 3.7).x},${hoek(3.7, 3.7).y} ${hoek(0.3, 3.7).x},${hoek(0.3, 3.7).y}`} fill="none" stroke={stand.open ? KLEUR.olijfLicht : T.t3a3833} strokeWidth={1} opacity={0.5} />
                    {/* naambord op de muur */}
                    <g>
                        <rect x={top.x + 22} y={top.y - MUUR + 10} width={110} height={18} rx={2} fill={KLEUR.grond} stroke={KLEUR.goud} />
                        <text x={top.x + 77} y={top.y - MUUR + 23} textAnchor="middle" className={s.kamernaam} fill={KLEUR.goud}>{kamer.naam.toUpperCase()}</text>
                    </g>

                    <Inrichting g={g} thema={kamer.thema} />

                    {/* de manager bij zijn bord, links */}
                    <g {...tik({ soort: 'manager' }, `Manager: ${STATUS_WOORD[stand.manager.status]}`)}>
                        {(() => {
                            const p = hoek(0.15, 3.1);
                            return (
                                <g>
                                    <rect x={p.x - 40} y={p.y - 56} width={34} height={26} rx={1} fill={KLEUR.creme} stroke={KLEUR.goudAntiek} />
                                    {stand.bord.slice(0, 4).map((r, n) => <rect key={r.id} x={p.x - 36} y={p.y - 52 + n * 6} width={18} height={3} fill={STATUS_KLEUR[r.status]} />)}
                                    <line x1={p.x - 34} y1={p.y - 30} x2={p.x - 34} y2={p.y - 14} stroke={KLEUR.staal} />
                                    <line x1={p.x - 12} y1={p.y - 30} x2={p.x - 12} y2={p.y - 14} stroke={KLEUR.staal} />
                                    <Poppetje x={p.x} y={p.y} soort="manager" status={stand.manager.status} />
                                </g>
                            );
                        })()}
                    </g>

                    {plekken.map(({ a, st, p }) => {
                        const voet = hoek(p[0] + 0.5, p[1] - 0.22);
                        return (
                            <g key={a.id} {...tik({ soort: 'agent', agent: a, stand: st }, `${a.naam}: ${STATUS_WOORD[st.status]}`)}>
                                <Poppetje x={voet.x} y={voet.y} soort={a.ai ? 'ai' : 'software'} status={st.status} />
                                <Bureau g={g} i={p[0]} j={p[1]} status={st.status} />

                            </g>
                        );
                    })}

                    {/* naamkaartjes bovenop alles, zodat geen bureau ze afdekt */}
                    {plekken.map(({ a, p }) => (
                        <g key={`naam-${a.id}`} pointerEvents="none">
                            {(() => {
                                    const n = hoek(p[0] + 0.5, p[1] + 0.7);
                                    const regels = naamRegels(a.naam);
                                    const b = Math.max(...regels.map((r) => r.length)) * 4.1 + 8;
                                    return (
                                        <g>
                                            <rect x={n.x - b / 2} y={n.y - 1} width={b} height={2 + regels.length * 8} rx={1.5} fill={KLEUR.grond} opacity={0.85} />
                                            {regels.map((r, i) => (
                                                <text key={i} x={n.x} y={n.y + 6.5 + i * 8} textAnchor="middle" className={s.kamernaam} fill={KLEUR.creme} style={{ fontSize: 6.5 }}>{r.toUpperCase()}</text>
                                            ))}
                                        </g>
                                    );
                                })()}
                        </g>
                    ))}

                    {/* de reviewer achter de gouden balie, rechtsvoor */}
                    <g {...tik({ soort: 'reviewer' }, `${kamer.reviewer.naam}: ${STATUS_WOORD[stand.reviewer.status]}`)}>
                        {(() => {
                            const voet = hoek(3.95, 3.3);
                            const n = hoek(3.75, 4.05);
                            return (
                                <g>
                                    <Poppetje x={voet.x} y={voet.y} soort="reviewer" status={stand.reviewer.status} />
                                    <Blok g={g} i={3.4} j={3.5} di={0.6} dj={0.42} z={16} boven={KLEUR.goud} links={KLEUR.goudAntiek} rechts={T.t8c6825} />
                                    <text x={n.x} y={n.y + 8} textAnchor="middle" className={s.kamernaam} fill={KLEUR.goud} style={{ fontSize: 7 }}>{kamer.reviewer.naam.toUpperCase()}</text>
                                </g>
                            );
                        })()}
                    </g>
                </svg>
            )}

            <section className={s.blok} aria-label="Opdrachtenbord">
                <h2 className={s.sub}>OPDRACHTENBORD</h2>
                {stand.bord.length === 0 ? (
                    <p className={s.klein}>{stand.open ? 'Nog geen opdrachten in deze kamer.' : (stand.gebouwd ? 'Nog geen klus gedraaid in deze kamer.' : 'Deze kamer is nog op slot.')}</p>
                ) : (
                    <ul className={s.bord}>
                        {stand.bord.map((r) => (
                            <li key={r.id} className={s.bordregel}>
                                <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden><circle cx="6" cy="6" r="5" fill={STATUS_KLEUR[r.status]} /></svg>
                                <span>{r.onderwerp}<span className={s.bordwie}>{STATUS_WOORD[r.status]}{r.wie !== 'manager' ? ` · ${r.wie}` : ''}</span></span>
                                <span className={s.bordtijd}>{wanneer(r.wanneer)}</span>
                            </li>
                        ))}
                    </ul>
                )}
            </section>

            <section className={s.blok} aria-label="Wie werkt hier">
                <h2 className={s.sub}>WIE WERKT HIER</h2>
                <ul className={s.agentlijst}>
                    <li>
                        <Button type="button" variant="ghost" className={s.agentknop} onClick={() => kies({ soort: 'manager' })} aria-pressed={gekozen?.soort === 'manager'}>
                            <svg width="30" height="34" viewBox="0 0 30 34" aria-hidden><Poppetje x={13} y={33} soort="manager" status={stand.manager.status} schaal={0.8} /></svg>
                            <span><span className={s.agentnaam}>Manager</span><span className={s.agentzin}>{stand.manager.zin}</span></span>
                            <span className={s.soortlabel}>Software</span>
                        </Button>
                    </li>
                    {kamer.agents.map((a, n) => (
                        <li key={a.id}>
                            <Button type="button" variant="ghost" className={s.agentknop} onClick={() => kies({ soort: 'agent', agent: a, stand: stand.agents[n] })} aria-pressed={gekozen?.soort === 'agent' && gekozen.agent.id === a.id}>
                                <svg width="30" height="34" viewBox="0 0 30 34" aria-hidden><Poppetje x={15} y={33} soort={a.ai ? 'ai' : 'software'} status={stand.agents[n].status} schaal={0.8} /></svg>
                                <span><span className={s.agentnaam}>{a.naam}</span><span className={s.agentzin}>{stand.agents[n].zin ?? a.klus}</span></span>
                                <span className={s.soortlabel}>{a.ai ? 'AI' : 'Software'}</span>
                            </Button>
                        </li>
                    ))}
                    <li>
                        <Button type="button" variant="ghost" className={s.agentknop} onClick={() => kies({ soort: 'reviewer' })} aria-pressed={gekozen?.soort === 'reviewer'}>
                            <svg width="30" height="34" viewBox="0 0 30 34" aria-hidden><Poppetje x={12} y={33} soort="reviewer" status={stand.reviewer.status} schaal={0.8} /></svg>
                            <span><span className={s.agentnaam}>{kamer.reviewer.naam}</span><span className={s.agentzin}>{stand.reviewer.zin ?? 'Reviewer'}</span></span>
                            <span className={s.soortlabel}>{kamer.reviewer.ai ? 'Deels AI' : 'Software'}</span>
                        </Button>
                    </li>
                </ul>
            </section>

            {gekozen && (
                <>
                    <div className={s.kaartachter} onClick={() => kies(null)} aria-hidden />
                    <div className={s.kaart} role="dialog" aria-modal="true" aria-label="Kaart">
                        <Kaart kamer={kamer} stand={stand} gekozen={gekozen} sluit={() => kies(null)} />
                    </div>
                </>
            )}
        </main>
    );
}

function StatusRegel({ st }: { st: PoppetjeStand }) {
    return (
        <p className={s.statusregel}>
            <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden><StatusIcoon status={st.status as Status} x={9} y={9} r={7.5} /></svg>
            <span><strong>{STATUS_WOORD[st.status]}</strong>{st.zin ? ` · ${st.zin}` : ''}<br /><span className={s.klein}>Laatste run: {wanneer(st.wanneer)}{st.kostenCents ? ` · € ${(st.kostenCents / 100).toFixed(2).replace('.', ',')}` : ''}</span></span>
        </p>
    );
}

function Kaart({ kamer, stand, gekozen, sluit }: { kamer: Kamer; stand: KamerStand; gekozen: NonNullable<Gekozen>; sluit: () => void }) {
    if (gekozen.soort === 'manager') {
        return (
            <>
                <div className={s.kaartkop}>
                    <svg width="30" height="36" viewBox="0 0 30 36" aria-hidden><Poppetje x={13} y={35} soort="manager" status={stand.manager.status} schaal={0.9} /></svg>
                    <h2 className={s.kaarttitel}>Manager</h2>
                    <Button type="button" variant="ghost" size="sm" className={s.sluit} onClick={sluit}>Sluiten</Button>
                </div>
                <StatusRegel st={stand.manager} />
                <p className={s.klus}>Zet de agents van deze kamer in de juiste volgorde aan het werk en meldt terug. Hij denkt en beslist niet.</p>
                <dl className={s.velden}>
                    <dt>Volgorde</dt><dd>{kamer.managerVolgorde || '—'}</dd>
                    <dt>Soort</dt><dd>Software, geen model</dd>
                    <dt>Kosten</dt><dd>€ 0</dd>
                    <dt>Bij twijfel</dt><dd>Twijfel van een agent wordt “wacht op jou”; de manager beslist nooit zelf.</dd>
                    <dt>Akkoord</dt><dd>{AKKOORD[0]}</dd>
                </dl>
            </>
        );
    }
    if (gekozen.soort === 'reviewer') {
        const r = kamer.reviewer;
        return (
            <>
                <div className={s.kaartkop}>
                    <svg width="30" height="36" viewBox="0 0 30 36" aria-hidden><Poppetje x={12} y={35} soort="reviewer" status={stand.reviewer.status} schaal={0.9} /></svg>
                    <h2 className={s.kaarttitel}>{r.naam}</h2>
                    <Button type="button" variant="ghost" size="sm" className={s.sluit} onClick={sluit}>Sluiten</Button>
                </div>
                <StatusRegel st={stand.reviewer} />
                <p className={s.klus}>Controleert het werk van {kamer.naam} voordat het op jouw lijstje komt.</p>
                <dl className={s.velden}>
                    <dt>Soort</dt><dd>{r.soort}</dd>
                </dl>
                <h3 className={s.sub} style={{ marginTop: 14 }}>CONTROLEERT</h3>
                <ul className={s.checks}>{r.checks.map((c) => <li key={c}>{c}</li>)}</ul>
            </>
        );
    }
    const { agent: a, stand: st } = gekozen;
    return (
        <>
            <div className={s.kaartkop}>
                <svg width="30" height="36" viewBox="0 0 30 36" aria-hidden><Poppetje x={15} y={35} soort={a.ai ? 'ai' : 'software'} status={st.status} schaal={0.9} /></svg>
                <h2 className={s.kaarttitel}>{a.naam}</h2>
                <Button type="button" variant="ghost" size="sm" className={s.sluit} onClick={sluit}>Sluiten</Button>
            </div>
            <StatusRegel st={st} />
            <p className={s.klus}>{a.klus}</p>
            <dl className={s.velden}>
                <dt>Soort</dt><dd>{a.soort}</dd>
                <dt>Pogingen</dt><dd>{a.pogingen}</dd>
                <dt>Kosten</dt><dd>{a.kosten}</dd>
                <dt>Bij twijfel</dt><dd>{a.bijTwijfel}</dd>
                <dt>Akkoord</dt><dd>{AKKOORD[a.akkoord] ?? a.akkoord}</dd>
                {a.taken.length > 0 && (<><dt>Draait in</dt><dd>{a.taken.join(', ')}</dd></>)}
                <dt>Kamer</dt><dd>{kamer.naam}</dd>
            </dl>
        </>
    );
}
