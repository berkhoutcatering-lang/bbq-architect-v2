/* ═══════════════════════════════════════════════════════════════
   Health View — KPI strip + verdeling + completeness
   TSX port van MRHealthView. Werkt op echte Gerecht[] uit Supabase.
   ═══════════════════════════════════════════════════════════════ */

'use client';

import { useMemo, useState } from 'react';
import { AlertTriangle, ChefHat, UtensilsCrossed } from 'lucide-react';
import type { Gerecht } from '@/types';
import { MREyebrow } from '@/components/menu/atoms';
import Link from 'next/link';
import { fmtEuro } from '@/components/menu/helpers';
import { median } from '@/lib/menu/bcgBerekening';

interface Props {
    gerechten: Gerecht[];
    /** Wat elk gerecht per gast kost (kostenPerGerecht); 0 = onbekend. */
    kosten: Record<string, number>;
    /** Null = niet te tellen. */
    componentCount?: number | null;
    /** Componenten die nog op opbrengst 1,000 staan (de standaardwaarde). */
    componentenZonderVerlies?: number | null;
}

/* ── Donut chart (SVG) ────────────────────────────────────── */
interface DonutSeg { label: string; value: number; color: string; }

function MRDonut({ data, size = 160 }: { data: DonutSeg[]; size?: number }) {
    const [hovered, setHovered] = useState<number | null>(null);
    const r = size / 2 - 16;
    const cx = size / 2;
    const cy = size / 2;
    const total = data.reduce((s, d) => s + d.value, 0) || 1;

    /* Pre-compute slices via reduce zodat we niet tijdens render
       een mutable counter bijhouden (react-hooks/immutability). */
    const slices = data.reduce<Array<DonutSeg & { startAngle: number; sweep: number }>>((acc, d) => {
        const prev = acc[acc.length - 1];
        const startAngle = prev ? prev.startAngle + prev.sweep : -90;
        const sweep = (d.value / total) * 360;
        acc.push({ ...d, startAngle, sweep });
        return acc;
    }, []);

    return (
        <svg width={size} height={size}>
            {slices.map((s, i) => {
                const { startAngle, sweep } = s;
                const pct = s.value / total;
                const start = {
                    x: cx + r * Math.cos((startAngle * Math.PI) / 180),
                    y: cy + r * Math.sin((startAngle * Math.PI) / 180),
                };
                const end = {
                    x: cx + r * Math.cos(((startAngle + sweep) * Math.PI) / 180),
                    y: cy + r * Math.sin(((startAngle + sweep) * Math.PI) / 180),
                };
                const large = sweep > 180 ? 1 : 0;
                const path = `M ${cx} ${cy} L ${start.x} ${start.y} A ${r} ${r} 0 ${large} 1 ${end.x} ${end.y} Z`;
                return (
                    <path
                        key={i}
                        d={path}
                        fill={s.color}
                        opacity={hovered === i ? 1 : 0.8}
                        stroke="var(--bg)"
                        strokeWidth={2}
                        onMouseEnter={() => setHovered(i)}
                        onMouseLeave={() => setHovered(null)}
                        style={{ cursor: 'pointer', transition: 'opacity .15s' }}
                    >
                        <title>{s.label}: {s.value} ({Math.round(pct * 100)}%)</title>
                    </path>
                );
            })}
            <circle cx={cx} cy={cy} r={r * 0.55} fill="var(--bg)" />
            <text x={cx} y={cy - 4} textAnchor="middle" fill="var(--text)" fontSize={20} fontWeight={600} fontFamily="var(--font-display)">{data.reduce((som, d) => som + d.value, 0)}</text>
            <text x={cx} y={cy + 12} textAnchor="middle" fill="var(--muted)" fontSize={10}>totaal</text>
        </svg>
    );
}

/* ── Horizontal bar chart ─────────────────────────────────── */
interface BarItem { label: string; value: number; color?: string; }

function MRBarChart({ items, maxVal }: { items: BarItem[]; maxVal: number }) {
    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {items.map((it, i) => (
                <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <span style={{
                        width: 140, fontSize: 12, color: 'var(--muted)',
                        overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', textAlign: 'right',
                    }}>{it.label}</span>
                    <div style={{ flex: 1, height: 20, background: 'color-mix(in srgb, var(--text) 4%, transparent)', borderRadius: 4, overflow: 'hidden' }}>
                        <div style={{
                            height: '100%',
                            width: `${maxVal > 0 ? (it.value / maxVal) * 100 : 0}%`,
                            background: it.color || 'var(--brand-gold, #eab750)',
                            borderRadius: 4, transition: 'width .3s',
                            display: 'flex', alignItems: 'center', justifyContent: 'flex-end', paddingRight: 6,
                        }}>
                            <span style={{ fontSize: 10, fontWeight: 600, color: '#000' }}>{it.value}</span>
                        </div>
                    </div>
                </div>
            ))}
        </div>
    );
}

/* ── Health View (main) ───────────────────────────────────── */
export function HealthView({ gerechten, kosten: kostPer, componentCount = 0, componentenZonderVerlies = 0 }: Props) {
    const stats = useMemo(() => {
        const allergenCount: Record<string, number> = {};
        let withFoto = 0;
        let withBeschrijving = 0;
        let withAllergens = 0;
        let withIngredienten = 0;

        gerechten.forEach((g) => {
            (g.allergenen ?? []).forEach((a) => { allergenCount[a] = (allergenCount[a] ?? 0) + 1; });
            if (g.foto_url) withFoto++;
            if (g.beschrijving && g.beschrijving.trim().length > 0) withBeschrijving++;
            if ((g.allergenen?.length ?? 0) > 0) withAllergens++;
            if ((g.ingredienten?.length ?? 0) > 0) withIngredienten++;
        });

        /* Alleen meten wat te meten valt; het aantal zonder kostprijs staat er los naast. */
        const kost = (g: Gerecht) => kostPer[String(g.id)] ?? 0;
        const meetbaar = gerechten.filter((g) => kost(g) > 0);
        const zonderKostprijs = gerechten.length - meetbaar.length;
        const kosten = meetbaar.map(kost);
        const tussen = (van: number, tot: number) => kosten.filter((k) => k >= van && k < tot).length;

        return {
            allergenCount,
            zonderKostprijs,
            meetbaar: meetbaar.length,
            middenKost: kosten.length > 0 ? median(kosten) : null,
            /* Bij een vast menu heeft een gerecht geen eigen marge; wat het per gast kost wel. */
            kostVakken: [
                { label: 'Tot € 1', value: tussen(0, 1) },
                { label: '€ 1 tot € 2', value: tussen(1, 2) },
                { label: '€ 2 tot € 4', value: tussen(2, 4) },
                { label: '€ 4 tot € 8', value: tussen(4, 8) },
                { label: '€ 8 of meer', value: tussen(8, Infinity) },
            ],
            completeness: {
                foto:          gerechten.length > 0 ? Math.round((withFoto / gerechten.length) * 100) : 0,
                beschrijving:  gerechten.length > 0 ? Math.round((withBeschrijving / gerechten.length) * 100) : 0,
                ingredienten:  gerechten.length > 0 ? Math.round((withIngredienten / gerechten.length) * 100) : 0,
                allergens:     gerechten.length > 0 ? Math.round((withAllergens / gerechten.length) * 100) : 0,
                /* De enige regel hier die je geld raakt, en juist die ontbrak. */
                kostprijs:     gerechten.length > 0 ? Math.round((meetbaar.length / gerechten.length) * 100) : 0,
            },
        };
    }, [gerechten, kostPer]);

    const allergenDonut: DonutSeg[] = Object.entries(stats.allergenCount).map(([k, v], i) => ({
        label: k, value: v,
        color: ['#fbbf24', '#f87171', '#60a5fa', '#a78bfa', '#4ade80', '#f472b6', '#fb923c', '#38bdf8'][i % 8],
    }));

    const bucketMax = Math.max(...stats.kostVakken.map((b) => b.value), 1);

    const completenessRows = [
        { label: 'Kostprijs bekend',        pct: stats.completeness.kostprijs },
        { label: 'Foto toegevoegd',         pct: stats.completeness.foto },
        { label: 'Beschrijving ingevuld',   pct: stats.completeness.beschrijving },
        { label: 'Ingrediënten gekoppeld',  pct: stats.completeness.ingredienten },
        { label: 'Allergenen bevestigd',    pct: stats.completeness.allergens },
    ];

    const kpiTiles = [
        { label: 'Gerechten', value: gerechten.length, Icon: ChefHat, color: 'var(--brand)' },
        { label: 'Componenten', value: componentCount ?? 'onbekend', Icon: UtensilsCrossed, color: 'var(--brand-gold, #eab750)' },
        { label: 'Unieke allergenen', value: Object.keys(stats.allergenCount).length, Icon: AlertTriangle, color: 'var(--amber, #f59e0b)' },
    ];

    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
            {/* KPI strip */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 150px), 1fr))', gap: 14 }}>
                {kpiTiles.map((k, i) => {
                    const I = k.Icon;
                    return (
                        <div key={i} className="mr-kpi-card">
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                                <MREyebrow>{k.label}</MREyebrow>
                                <I size={14} color={k.color} />
                            </div>
                            <div style={{ fontFamily: 'var(--font-display)', fontSize: 28, fontWeight: 500, fontVariantNumeric: 'tabular-nums' }}>{k.value}</div>
                        </div>
                    );
                })}
            </div>

            {/* Two-column: kosten per gast + allergen donut */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 300px), 1fr))', gap: 16 }}>
                <div className="mr-analyse-card">
                    <MREyebrow style={{ marginBottom: 14 }}>Kosten per gast</MREyebrow>
                    <MRBarChart items={stats.kostVakken} maxVal={bucketMax} />
                    <div style={{ marginTop: 12, fontSize: 11, color: 'var(--muted)', lineHeight: 1.5 }}>
                        {stats.middenKost == null ? (
                            <>Nog geen enkele kostprijs bekend, dus er valt nog niets te vergelijken.</>
                        ) : (
                            <>
                                Middelste kostprijs: <strong style={{ color: 'var(--text)' }}>{fmtEuro(stats.middenKost)}</strong>
                                {' '}per gast, van {stats.meetbaar} van de {gerechten.length} gerechten.
                            </>
                        )}
                        {stats.zonderKostprijs > 0 && (
                            <div style={{ marginTop: 6 }}>
                                {/* Deze telden eerder mee als 0% marge — als slechte gerechten
                                    in plaats van als onbekende. */}
                                <strong style={{ color: 'var(--amber, #f59e0b)' }}>
                                    {stats.zonderKostprijs} {stats.zonderKostprijs === 1 ? 'gerecht heeft' : 'gerechten hebben'} nog geen kostprijs
                                </strong>{' '}
                                en {stats.zonderKostprijs === 1 ? 'staat' : 'staan'} hier niet in.{' '}
                                <Link href="/gerechten" style={{ color: 'var(--brand)', fontWeight: 600 }}>Naar de gerechten →</Link>
                            </div>
                        )}
                    </div>
                </div>

                <div className="mr-analyse-card">
                    <MREyebrow style={{ marginBottom: 14 }}>Snijverlies</MREyebrow>
                    {/* De opbrengstfactor bestaat al en wordt overal doorgerekend,
                        maar staat standaard op 1,0. Zolang die blijft staan rekent
                        de app alsof je van een kilo bavette een kilo op het bord
                        krijgt, en leest je marge structureel te gunstig. */}
                    {componentCount === null || componentenZonderVerlies === null ? (
                        <p style={{ fontSize: 12.5, color: 'var(--muted)', lineHeight: 1.55 }}>
                            De componenten konden niet geteld worden, dus dit is nu onbekend. Ververs het scherm.
                        </p>
                    ) : componentCount === 0 ? (
                        <p style={{ fontSize: 12.5, color: 'var(--muted)', lineHeight: 1.55 }}>
                            Nog geen componenten. Zodra je bouwstenen aanmaakt kun je per stuk
                            vastleggen hoeveel je van je inkoop overhoudt.
                        </p>
                    ) : componentenZonderVerlies === 0 ? (
                        <p style={{ fontSize: 12.5, color: 'var(--muted)', lineHeight: 1.55 }}>
                            Alle {componentCount} componenten hebben een opbrengst ingevuld.
                        </p>
                    ) : (
                        <>
                            <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
                                <span style={{ fontFamily: 'var(--font-display)', fontSize: 32, fontWeight: 500, fontVariantNumeric: 'tabular-nums' }}>
                                    {componentenZonderVerlies}
                                </span>
                                <span style={{ fontSize: 12.5, color: 'var(--muted)' }}>
                                    van de {componentCount} componenten
                                </span>
                            </div>
                            <p style={{ fontSize: 12.5, color: 'var(--muted)', lineHeight: 1.55, marginTop: 8 }}>
                                staan op 100% opbrengst: de app rekent dan alsof je van een kilo
                                inkoop een kilo op het bord krijgt. Voor een fles saus klopt dat.
                                Voor vlees dat je zelf uitsnijdt niet, en dan valt je kostprijs te
                                laag uit.
                            </p>
                            <Link href="/gerechten/componenten" style={{ fontSize: 12, fontWeight: 600, color: 'var(--brand)', display: 'inline-flex', marginTop: 10, minHeight: 32, alignItems: 'center' }}>
                                Opbrengst per component invullen →
                            </Link>
                        </>
                    )}
                </div>

                <div className="mr-analyse-card">
                    <MREyebrow style={{ marginBottom: 14 }}>Allergenen overzicht</MREyebrow>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
                        <MRDonut
                            data={allergenDonut.length > 0 ? allergenDonut : []}
                            size={140}
                        />
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                            {allergenDonut.slice(0, 6).map((a, i) => (
                                <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5 }}>
                                    <span style={{ width: 8, height: 8, borderRadius: 2, background: a.color, flexShrink: 0 }} />
                                    <span style={{ color: 'var(--muted)' }}>{a.label}</span>
                                    <span style={{ fontWeight: 600, marginLeft: 'auto' }}>{a.value}</span>
                                </div>
                            ))}
                            {allergenDonut.length === 0 && (
                                <span style={{ fontSize: 12, color: 'var(--muted)', fontStyle: 'italic' }}>Geen allergenen geregistreerd</span>
                            )}
                        </div>
                    </div>
                </div>
            </div>

            {/* Hoe compleet je gerechten zijn */}
            <div className="mr-analyse-card">
                {/* Stond in het Engels op een Nederlands scherm. */}
                <MREyebrow style={{ marginBottom: 14 }}>Hoe compleet zijn je gerechten</MREyebrow>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {completenessRows.map((c, i) => {
                        const color = c.pct >= 75 ? 'var(--green, #22c55e)' : c.pct >= 50 ? 'var(--amber, #f59e0b)' : 'var(--red, #ef4444)';
                        return (
                            <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                                <span style={{ width: 180, fontSize: 12, color: 'var(--muted)' }}>{c.label}</span>
                                <div style={{ flex: 1, height: 8, background: 'color-mix(in srgb, var(--text) 4%, transparent)', borderRadius: 4, overflow: 'hidden' }}>
                                    <div style={{ height: '100%', width: `${c.pct}%`, background: color, borderRadius: 4, transition: 'width .4s' }} />
                                </div>
                                <span style={{ fontSize: 12, fontWeight: 600, fontVariantNumeric: 'tabular-nums', width: 40, textAlign: 'right', color }}>{c.pct}%</span>
                            </div>
                        );
                    })}
                </div>
            </div>
        </div>
    );
}
