'use client';

import Link from 'next/link';
import { AlertTriangle, Calendar, Sparkles, CheckCircle2, GanttChart, Plus, RotateCw, SlidersHorizontal } from 'lucide-react';

import Button from '@/components/Button';
import styles from '../haccp.module.css';
import { klusRegel } from '@/lib/haccp/metingen';
import { type CitationMode, type HaccpCheck, type HaccpDish, type HaccpEvent } from '../_data';
import { CheckCard, Pill, TypingDots } from './atoms';
import ResourceTimeline from './ResourceTimeline';

interface Props {
    event: HaccpEvent;
    dishes: HaccpDish[];
    checks: HaccpCheck[];
    generating: boolean;
    /** Waarom er geen controlelijst is. Dan tonen we dat, en geen voorbeeldlijst. */
    fout: string | null;
    onRetry: () => void;
    onProceed: () => void;
    citeMode: CitationMode;
}

export default function AiGenerateView({
    event,
    dishes,
    checks,
    generating,
    fout,
    onRetry,
    onProceed,
    citeMode,
}: Props) {
    const total = checks.length;
    const highRisk = checks.filter((c) => c.risk === 'hoog').length;
    const gerechten = `${dishes.length} ${dishes.length === 1 ? 'gerecht' : 'gerechten'}`;
    const klaar = !generating && !fout && total > 0;
    const dishLookup = (id: string) => dishes.find((d) => d.id === id)?.name;

    return (
        <div style={{ maxWidth: 900, margin: '0 auto' }}>
            <div
                className="metal"
                style={{ marginBottom: 20, borderLeft: '3px solid var(--brand-gold)' }}
            >
                <div
                    style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 16,
                        padding: '14px 20px',
                    }}
                >
                    <div
                        style={{
                            width: 44,
                            height: 44,
                            borderRadius: 12,
                            background: 'rgba(234,183,80,.08)',
                            border: '1px solid rgba(234,183,80,.25)',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                        }}
                    >
                        <Calendar size={20} color="var(--brand)" />
                    </div>
                    <div style={{ flex: 1 }}>
                        <div
                            style={{
                                fontSize: 16,
                                fontWeight: 600,
                                fontFamily: 'var(--font-display)',
                            }}
                        >
                            {event.title}
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                            {klusRegel(event, event.dayLabel, event.type)}
                        </div>
                    </div>
                    {event.status && (
                        <Pill variant={event.status === 'bevestigd' ? 'ok' : 'draft'}>{event.status}</Pill>
                    )}
                </div>
            </div>

            {fout && (
                <div className={`metal ${styles.fadeUp}`} role="alert" style={{ padding: 20, borderLeft: '3px solid var(--amber)', marginBottom: 20 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 15, fontWeight: 600 }}>
                        <AlertTriangle size={18} color="var(--amber)" />
                        Er is geen controlelijst
                    </div>
                    <p style={{ fontSize: 13, color: 'var(--muted)', margin: '8px 0 16px', lineHeight: 1.5 }}>
                        {fout} Meten kan altijd in de veldmodus.
                    </p>
                    <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                        <Button variant="brand" icon={<RotateCw size={14} />} onClick={onRetry}>
                            Opnieuw proberen
                        </Button>
                        <Link href="/haccp/field" className="btn btn-ghost">Naar de veldmodus</Link>
                    </div>
                </div>
            )}

            {!fout && <div className={styles.aiStatusBar} style={{ marginBottom: 20 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <div
                        className={`${styles.aiStatusIcon} ${generating ? styles.aiStatusIconGenerating : styles.aiStatusIconDone}`}
                    >
                        {generating ? (
                            <Sparkles size={18} color="var(--brand)" />
                        ) : (
                            <CheckCircle2 size={18} color="var(--green)" />
                        )}
                    </div>
                    <div>
                        <div style={{ fontSize: 14, fontWeight: 600 }}>
                            {generating ? (
                                <>
                                    {dishes.length ? `Pitmaster AI kijkt naar ${gerechten}` : 'Gerechten van de klus ophalen'}
                                    <TypingDots />
                                </>
                            ) : (
                                'HACCP-plan gereed'
                            )}
                        </div>
                        <div
                            style={{ fontSize: 12, color: 'var(--muted)', marginTop: 2 }}
                        >
                            {generating
                                ? 'Even geduld, de controles komen zo binnen'
                                : `${total} checks · ${gerechten} · ${highRisk} hoog-risico`}
                        </div>
                    </div>
                </div>
            </div>}

            <div
                style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                    marginBottom: 24,
                }}
            >
                {checks.map((c, i) => (
                    <CheckCard
                        key={c.id}
                        check={c}
                        idx={i}
                        citeMode={citeMode}
                        dishLookup={dishLookup}
                    />
                ))}
            </div>

            {klaar && event.servingHour !== null && (
                <div
                    className={`metal ${styles.fadeUp}`}
                    style={{ marginBottom: 24 }}
                >
                    <div
                        className="metal-head"
                        style={{ display: 'flex', alignItems: 'center', gap: 8 }}
                    >
                        <GanttChart size={15} color="var(--brand-gold)" />
                        <span style={{ fontSize: 14, fontWeight: 600 }}>
                            Event-tijdslijn
                        </span>
                    </div>
                    <div style={{ padding: '12px 18px', overflowX: 'auto' }}>
                        <ResourceTimeline
                            checks={checks}
                            dishes={dishes}
                            servingH={event.servingHour}
                        />
                    </div>
                </div>
            )}

            {klaar && (
                <div
                    className={styles.fadeUp}
                    style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}
                >
                    <Button variant="ghost" icon={<Plus size={14} />}>
                        Eigen check toevoegen
                    </Button>
                    <Button
                        variant="brand"
                        icon={<SlidersHorizontal size={14} />}
                        onClick={onProceed}
                    >
                        Checklist overnemen &amp; aanpassen
                    </Button>
                </div>
            )}
        </div>
    );
}
