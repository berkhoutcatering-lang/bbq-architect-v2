/**
 * Het pand: Mathijs' tekening van het kantoor met levende pixelpoppetjes erop.
 * Wie aan het werk is, typt of loopt; wie vrij is, slaapt; wie op jou wacht,
 * steekt zijn hand op; wie vastzit, krijgt een rood kruis. Alles komt uit de
 * echte stand (stand.ts): de tekening zelf verandert niet.
 *
 * Twee standen: het hele pand (hotel, elke kamer is een link) en één kamer
 * ingezoomd (poppetjes zijn aan te tikken).
 */
import { KAMERS } from '@/lib/kantoor/hotel/register';
import type { HotelStand, KamerStand, Status } from '@/lib/kantoor/hotel/stand';
import { PAND, PAND_KAMERS, zeshoek } from '@/lib/kantoor/hotel/pand';
import { PandLeven, binnenPlekken } from './PandLeven';
import { STATUS_WOORD } from './teken';
import { PIX } from './palet';
import s from './pand.module.css';

export type Tik = (wat: { soort: 'agent'; index: number } | { soort: 'manager' } | { soort: 'reviewer' }) => void;

const KLEUR_STATUS: Record<Status, string> = { bezig: PIX.bezig, klaar: PIX.klaar, vast: PIX.vast, wacht_op_jou: PIX.wacht, vrij: PIX.vrij };

function Naambord({ x, y, naam, st }: { x: number; y: number; naam: string; st?: KamerStand }) {
    const b = naam.length * 14.6 + (st ? 52 : 24);
    const kleur = st ? KLEUR_STATUS[st.lampje] : PIX.goud;
    return (
        <g pointerEvents="none">
            <rect x={x - b / 2} y={y - 18} width={b} height={34} rx={3} fill={PIX.rand} opacity={0.86} stroke={PIX.goudDonker} strokeWidth={2} />
            <text x={x - b / 2 + 12} y={y + 7} className={s.naam}>{naam.toUpperCase()}</text>
            {st && (
                <g>
                    <circle cx={x + b / 2 - 20} cy={y - 1} r={11} fill={kleur} className={st.lampje === 'wacht_op_jou' || st.lampje === 'vast' ? s.knipper : undefined} />
                    {st.lopend > 0 && <text x={x + b / 2 - 20} y={y + 5} textAnchor="middle" className={s.getal}>{st.lopend}</text>}
                </g>
            )}
        </g>
    );
}

const NAMEN: Record<string, string> = { penthouse: 'Penthouse · jij', bibliotheek: 'Bibliotheek' };

/** Het hele pand: de tekening, het leven erop, en de kamers als links. */
export function PandOverzicht({ stand, voorbeeld }: { stand: HotelStand; voorbeeld: boolean }) {
    const st = new Map(stand.kamers.map((k) => [k.slug, k]));
    const vb = voorbeeld ? '?voorbeeld=1' : '';
    const open = stand.penthouse.keuzes.filter((k) => !k.gekozen).length;
    return (
        <div className={s.lagen}>
            <svg viewBox={`0 0 ${PAND.breed} ${PAND.hoog}`} className={s.pand} aria-hidden>
                <image href={PAND.beeld} x={0} y={0} width={PAND.breed} height={PAND.hoog} className={s.beeld} />
            </svg>
            <PandLeven stand={stand} modus="pand" className={s.leven} />
            <svg viewBox={`0 0 ${PAND.breed} ${PAND.hoog}`} className={s.boven} role="img" aria-label="Het kantoor: alle kamers met hun poppetjes">
                {PAND_KAMERS.map((k) => {
                    const kamer = KAMERS.find((x) => x.slug === k.slug);
                    const ks = st.get(k.slug);
                    const href = k.slug === 'penthouse' ? '/kantoor/vandaag' : k.slug === 'bibliotheek' ? `/kantoor/bibliotheek${vb}` : `/kantoor/kamer/${k.slug}${vb}`;
                    const naam = kamer?.naam ?? NAMEN[k.slug] ?? k.slug;
                    return (
                        <a key={k.slug} href={href} aria-label={ks ? `${naam}: ${STATUS_WOORD[ks.lampje]}` : naam}>
                            <polygon points={zeshoek(k)} className={s.vak} />
                            <Naambord x={k.naam.x} y={k.naam.y} naam={k.slug === 'penthouse' ? `Jij · ${open} keuze${open === 1 ? '' : 's'}` : naam} st={ks} />
                        </a>
                    );
                })}
                <g pointerEvents="none">
                    <rect x={588} y={1156} width={152} height={34} rx={3} fill={PIX.rand} opacity={0.88} stroke={PIX.goud} strokeWidth={2} />
                    <text x={664} y={1180} textAnchor="middle" className={s.meter}>AI € {stand.kelder.vandaagEur.toFixed(2).replace('.', ',')}</text>
                </g>
            </svg>
        </div>
    );
}

/** Eén kamer, groot: het kamerblad met de poppetjes; aantikken opent hun kaart. */
export function PandKamerBeeld({ slug, st, tik }: { slug: string; st: KamerStand; tik: Tik }) {
    const kamer = KAMERS.find((x) => x.slug === slug);
    if (!kamer || !PAND_KAMERS.some((x) => x.slug === slug)) return null;
    const p = binnenPlekken(kamer.agents.length);
    const doelen: { key: string; x: number; y: number; label: string; status: Status; wat: Parameters<Tik>[0] }[] = [
        ...kamer.agents.map((a, n) => ({ key: a.id, x: p.agents[n].x, y: p.agents[n].y, label: a.naam, status: st.agents[n].status, wat: { soort: 'agent' as const, index: n } })),
        { key: 'manager', x: p.manager.x, y: p.manager.y, label: 'Manager', status: st.manager.status, wat: { soort: 'manager' } },
        { key: 'reviewer', x: p.reviewer.x, y: p.reviewer.y, label: kamer.reviewer.naam, status: st.reviewer.status, wat: { soort: 'reviewer' } },
    ];
    return (
        <div className={s.lagen}>
            <PandLeven stand={{ kamers: [st] }} modus="kamer" slug={slug} className={s.kamerleven} />
            <svg viewBox="0 0 512 341" className={s.boven} role="group" aria-label="De kamer met de poppetjes; tik er een aan">
                {doelen.map((d) => (
                    <g key={d.key} role="button" tabIndex={0} className={s.tikbaar} aria-label={`${d.label}: ${STATUS_WOORD[st.open ? d.status : 'vrij']}`}
                        onClick={() => tik(d.wat)}
                        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tik(d.wat); } }}>
                        <rect x={d.x - 40} y={d.y - 118} width={80} height={122} fill="transparent" />
                    </g>
                ))}
            </svg>
        </div>
    );
}

export const heeftPandKamer = (slug: string) => PAND_KAMERS.some((k) => k.slug === slug);

const STAND_ZIN: Record<Status, string> = { bezig: 'Aan het werk', klaar: 'Alles klaar', vast: 'Loopt vast', wacht_op_jou: 'Wacht op jou', vrij: 'Rustig' };

/**
 * Het kantoor overzichtelijk: bovenaan het penthouse (jij), daaronder elke
 * kamer als losse kaart. Op een kaart staan alleen wie bezig is, vastzit of
 * op jou wacht; tik een kaart aan voor de hele kamer.
 */
export function Kantoorkaarten({ stand, voorbeeld }: { stand: HotelStand; voorbeeld: boolean }) {
    const st = new Map(stand.kamers.map((k) => [k.slug, k]));
    const vb = voorbeeld ? '?voorbeeld=1' : '';
    const open = stand.penthouse.keuzes.filter((k) => !k.gekozen).length;
    const kamers = PAND_KAMERS.filter((k) => k.slug !== 'penthouse');
    return (
        <div className={s.kaarten}>
            <a href="/kantoor/vandaag" className={s.penthouse} aria-label={`Penthouse: ${open} keuze${open === 1 ? '' : 's'} voor jou`}>
                <img src="/beeld/penthouse.webp" alt="" className={s.penthousebeeld} />
                <span className={s.penthousekop}>
                    <span className={s.penthousenaam}>PENTHOUSE · JIJ</span>
                    <span className={open > 0 ? s.penthouselijst : s.penthouselijstleeg}>
                        {open > 0 ? `${open} keuze${open === 1 ? '' : 's'} voor jou` : 'Niets voor jou'}
                    </span>
                </span>
            </a>
            <ul className={s.raster}>
                {kamers.map((k) => {
                    const kamer = KAMERS.find((x) => x.slug === k.slug);
                    const ks = st.get(k.slug);
                    const naam = kamer?.naam ?? NAMEN[k.slug] ?? k.slug;
                    const href = k.slug === 'bibliotheek' ? `/kantoor/bibliotheek${vb}` : `/kantoor/kamer/${k.slug}${vb}`;
                    const lamp = ks?.lampje ?? 'vrij';
                    const zin = k.slug === 'bibliotheek' ? 'Jouw regels'
                        : k.slug === 'onderhoud' ? `AI vandaag € ${stand.kelder.vandaagEur.toFixed(2).replace('.', ',')}`
                        : `${STAND_ZIN[lamp]}${ks?.lopend ? ` · ${ks.lopend}` : ''}`;
                    return (
                        <li key={k.slug}>
                            <a href={href} className={`${s.kaart} ${lamp === 'wacht_op_jou' ? s.kaartwacht : lamp === 'vast' ? s.kaartvast : ''}`} aria-label={`${naam}: ${zin}`}>
                                {ks ? <PandLeven stand={{ kamers: [ks] }} modus="kamer" slug={k.slug} kaart className={s.kaartbeeld} />
                                    : <PandLeven stand={{ kamers: [] }} modus="kamer" slug={k.slug} kaart className={s.kaartbeeld} />}
                                <span className={s.kaartvoet}>
                                    <span className={s.kaartlamp} data-status={lamp} />
                                    <span className={s.kaartnaam}>{naam.toUpperCase()}</span>
                                    <span className={s.kaartzin}>{zin}</span>
                                </span>
                            </a>
                        </li>
                    );
                })}
            </ul>
        </div>
    );
}
