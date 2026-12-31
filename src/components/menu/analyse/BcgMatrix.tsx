/* ═══════════════════════════════════════════════════════════════
   BCG Matrix — Populariteit vs. Marge (interactive SVG)

   De populariteit kwam hier uit een stabiele hash van het gerecht-id: een
   getal tussen 20 en 100 dat niets met verkopen te maken had. Twee gerechten
   met dezelfde marge belandden in verschillende kwadranten omdat hun UUID
   anders spelde. Daardoor sprak deze pagina /marges tegen — die telt wél
   echt — en zei het bijschrift "populariteit is nu nog een schatting", wat
   een hash niet is.

   Nu komt `popularity` van de serverkant, geteld uit eventmenu's en
   offertes met countDishPopularity: dezelfde bron als /marges.

   De kwadrantgrens ligt op de mediaan van je eigen gerechten, niet op een
   vaste 50/65. Dat is de standaard-BCG-methode (Pavesic) en het is de enige
   grens die betekenis heeft zolang de aantallen klein zijn: bij hoogstens
   een paar offertes per gerecht zou "meer dan 50 keer verkocht" nooit
   voorkomen en was alles een hond.
   ═══════════════════════════════════════════════════════════════ */

'use client';

import { useMemo, useState } from 'react';
import type { Gerecht } from '@/types';
import { fmtEuro, getMargin } from '@/components/menu/helpers';
import { formatPercent } from '@/lib/format';
import { plekInHelft } from './plek';

interface Props {
    gerechten: Gerecht[];
    /* Hoe vaak een gerecht op een eventmenu of offerte staat, per gerecht-id. */
    popularity?: Record<string | number, number>;
}

type Quadrant = 'stars' | 'puzzle' | 'plow' | 'dogs';

interface QuadDef {
    id: Quadrant;
    label: string;
    emoji: string;
    bg: string;
    border: string;
    color: string;
}

const QUADRANTS: QuadDef[] = [
    { id: 'stars',  label: 'Sterren',      emoji: '⭐', bg: 'rgba(34,197,94,.04)', border: 'rgba(34,197,94,.15)', color: '#22c55e' },
    { id: 'puzzle', label: 'Puzzels',      emoji: '🧩', bg: 'rgba(234,183,80,.04)', border: 'rgba(234,183,80,.15)', color: '#eab750' },
    { id: 'plow',   label: 'Werkpaarden', emoji: '🐴', bg: 'rgba(59,130,246,.04)', border: 'rgba(59,130,246,.15)', color: '#3b82f6' },
    { id: 'dogs',   label: 'Blijven liggen', emoji: '🐕', bg: 'rgba(239,68,68,.04)',  border: 'rgba(239,68,68,.15)', color: '#ef4444' },
];

function mediaan(arr: number[]): number {
    if (arr.length === 0) return 0;
    const g = arr.slice().sort((a, b) => a - b);
    const m = Math.floor(g.length / 2);
    return g.length % 2 !== 0 ? g[m] : (g[m - 1] + g[m]) / 2;
}

function getQuadrant(popularity: number, margin: number, grensPop: number, grensMarge: number): Quadrant {
    const highPop = popularity >= grensPop;
    const highMargin = margin >= grensMarge;
    if (highPop && highMargin) return 'stars';
    if (!highPop && highMargin) return 'puzzle';
    if (highPop && !highMargin) return 'plow';
    return 'dogs';
}

export function BcgMatrix({ gerechten, popularity }: Props) {
    const [hovered, setHovered] = useState<string | number | null>(null);
    const [activeQ, setActiveQ] = useState<Quadrant | null>(null);

    const W = 520, H = 400, PAD = 50;
    /* Het vlak waar alles in valt; de vier vakken delen het precies in vieren. */
    const VLAK = { x: PAD, y: 10, b: W - PAD - 10, h: H - PAD - 10 };

    const { enriched, grensPop, grensMarge, maxPop, maxMarge, heeftEchteData, zonderKostprijs } = useMemo(() => {
        const alles = gerechten.map((g) => ({
            ...g,
            pop: popularity?.[String(g.id)] ?? 0,
            margin: getMargin(g),
        }));
        /* Een gerecht zonder kostprijs krijgt marge 0. Namen we die mee, dan
           zakte de mediaan naar 0 en gold "marge >= 0" voor iedereen: alles
           werd een ster, ook wat we niet kunnen beoordelen. De gedeelde
           bibliotheek slaat ze daarom over; hier ook, met de telling erbij. */
        const basis = alles.filter((d) => d.margin > 0);
        /* Nul keer gekozen is nooit "populair", ook niet als dat het midden is. */
        const gPop = Math.max(1, mediaan(basis.map((d) => d.pop)));
        const gMarge = mediaan(basis.map((d) => d.margin));
        return {
            enriched: basis.map((d) => ({ ...d, quadrant: getQuadrant(d.pop, d.margin, gPop, gMarge) })),
            grensPop: gPop,
            grensMarge: gMarge,
            maxPop: Math.max(1, ...basis.map((d) => d.pop)),
            maxMarge: Math.max(1, ...basis.map((d) => d.margin)),
            heeftEchteData: !!popularity && basis.some((d) => d.pop > 0),
            zonderKostprijs: alles.length - basis.length,
        };
    }, [gerechten, popularity]);

    const qCounts: Record<Quadrant, number> = { stars: 0, puzzle: 0, plow: 0, dogs: 0 };
    enriched.forEach((d) => { qCounts[d.quadrant]++; });

    /* De grens (de mediaan) ligt altijd in het midden, dus een stip staat
       altijd in het vak van zijn eigen kleur en nooit buiten de rand. */
    const dotX = (pop: number) => VLAK.x + plekInHelft(pop, grensPop, maxPop) * VLAK.b;
    const dotY = (m: number) => VLAK.y + (1 - plekInHelft(m, grensMarge, maxMarge)) * VLAK.h;
    /* Het naamkaartje blijft binnen beeld, ook bij een stip tegen de rand. */
    const tipX = (pop: number) => Math.min(W - 72, Math.max(72, dotX(pop)));
    const tipY = (m: number) => Math.max(2, dotY(m) - 46);
    const vak = (q: Quadrant) => ({ x: VLAK.x + (q === 'stars' || q === 'plow' ? VLAK.b / 2 : 0), y: VLAK.y + (q === 'plow' || q === 'dogs' ? VLAK.h / 2 : 0) });

    return (
        <div>
            <svg width={W} style={{ display: 'block', margin: '0 auto', maxWidth: '100%', height: 'auto' }} viewBox={`0 0 ${W} ${H}`}>
                {/* Quadrant backgrounds */}
                {QUADRANTS.map((q) => {
                    const { x, y } = vak(q.id);
                    const isActive = activeQ === q.id;
                    return (
                        <rect
                            key={q.id}
                            x={x} y={y}
                            width={VLAK.b / 2} height={VLAK.h / 2}
                            rx={8}
                            fill={isActive ? q.border : q.bg}
                            stroke={q.border}
                            strokeWidth={1}
                            style={{ cursor: 'pointer', transition: 'fill .2s' }}
                            onClick={() => setActiveQ(isActive ? null : q.id)}
                        />
                    );
                })}

                {/* Axes */}
                <line x1={PAD} y1={H - PAD} x2={W - 10} y2={H - PAD} stroke="var(--border)" strokeWidth={1} />
                <line x1={PAD} y1={10} x2={PAD} y2={H - PAD} stroke="var(--border)" strokeWidth={1} />
                <text x={W / 2} y={H - 8} textAnchor="middle" fill="var(--muted)" fontSize={10}>Hoe vaak gekozen →</text>
                <text x={12} y={H / 2} textAnchor="middle" fill="var(--muted)" fontSize={10} transform={`rotate(-90,12,${H / 2})`}>Wat je overhoudt →</text>

                {/* Quadrant labels */}
                {QUADRANTS.map((q) => {
                    const { x, y } = vak(q.id);
                    return (
                        <text
                            key={q.id + 'l'}
                            x={x + VLAK.b / 4}
                            y={y + 20}
                            textAnchor="middle"
                            fill="var(--muted)"
                            fontSize={11}
                            fontWeight={600}
                            style={{ pointerEvents: 'none' }}
                        >
                            {q.emoji} {q.label} ({qCounts[q.id]})
                        </text>
                    );
                })}

                {/* Dots */}
                {enriched.map((d) => {
                    const isHov = hovered === d.id;
                    const isFiltered = activeQ != null && d.quadrant !== activeQ;
                    return (
                        <g key={d.id} onMouseEnter={() => setHovered(d.id)} onMouseLeave={() => setHovered(null)} style={{ cursor: 'pointer' }}>
                            <circle
                                cx={dotX(d.pop)}
                                cy={dotY(d.margin)}
                                r={isHov ? 8 : 5}
                                fill={QUADRANTS.find((q) => q.id === d.quadrant)!.color}
                                opacity={isFiltered ? 0.15 : 0.85}
                                stroke={isHov ? '#fff' : 'none'}
                                strokeWidth={2}
                                style={{ transition: 'r .15s, opacity .2s' }}
                            />
                            {isHov && (
                                <g style={{ pointerEvents: 'none' }}>
                                    <rect x={tipX(d.pop) - 70} y={tipY(d.margin)} width={140} height={34} rx={6} fill="rgba(0,0,0,.85)" stroke="var(--border)" />
                                    <text x={tipX(d.pop)} y={tipY(d.margin) + 14} textAnchor="middle" fill="#fff" fontSize={11} fontWeight={500}>{d.naam}</text>
                                    <text x={tipX(d.pop)} y={tipY(d.margin) + 26} textAnchor="middle" fill="var(--muted)" fontSize={10}>{formatPercent(d.margin, 0)} · {fmtEuro(Number(d.verkoopprijs ?? d.prijs ?? 0))} · {d.pop}×</text>
                                </g>
                            )}
                        </g>
                    );
                })}
            </svg>

            {/* Quadrant cards below */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 10, marginTop: 16 }}>
                {QUADRANTS.map((q) => (
                    <button
                        key={q.id}
                        className="mr-quad-card"
                        onClick={() => setActiveQ(activeQ === q.id ? null : q.id)}
                        style={{
                            borderColor: activeQ === q.id ? q.border : 'var(--border)',
                            background: activeQ === q.id ? q.bg : 'var(--bg-subtle)',
                            cursor: 'pointer', fontFamily: 'var(--font-sans)', color: 'var(--text)',
                        }}
                    >
                        <div style={{ fontSize: 20, marginBottom: 4 }}>{q.emoji}</div>
                        <div style={{ fontSize: 13, fontWeight: 600 }}>{q.label}</div>
                        <div style={{ fontSize: 22, fontFamily: 'var(--font-display)', fontWeight: 500, marginTop: 4 }}>{qCounts[q.id]}</div>
                    </button>
                ))}
            </div>

            {/* Zeg waar de assen op staan; anders is een kwadrant een mening. */}
            <div style={{ marginTop: 14, fontSize: 11, color: 'var(--muted)', lineHeight: 1.55 }}>
                {enriched.length === 0 ? (
                    'Nog geen gerecht met een kostprijs, dus er is niets te vergelijken. Koppel componenten aan je gerechten of vul een kostprijs in.'
                ) : (
                    <>
                        {heeftEchteData
                            ? `Populariteit = hoe vaak een gerecht op een eventmenu of offerte staat. De grens ligt op het midden van je eigen gerechten: ${grensPop}× gekozen en ${formatPercent(grensMarge, 0)} marge.`
                            : `Nog geen gerecht op een eventmenu of offerte, dus alles staat links. De grens voor de marge ligt op het midden van je eigen gerechten (${formatPercent(grensMarge, 0)}).`}
                        {zonderKostprijs > 0 && (
                            <> {zonderKostprijs} van de {enriched.length + zonderKostprijs} gerechten {zonderKostprijs === 1 ? 'staat' : 'staan'} hier niet in: daarvan is de kostprijs nog onbekend.</>
                        )}
                    </>
                )}
            </div>
        </div>
    );
}
