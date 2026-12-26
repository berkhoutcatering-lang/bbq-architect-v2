'use client';

import { useState, type ReactNode } from 'react';
import {
    ShieldCheck,
    Calendar,
    ChefHat,
    Search,
    ChevronRight,
    FolderOpen,
    ArrowRight,
} from 'lucide-react';

import Button from '@/components/Button';
import { klusRegel, klusUitEvent, toonDag, type KlusRij } from '@/lib/haccp/metingen';
import { useSupabase } from '@/lib/useSupabase';
import type { DbEvent } from '@/types';
import styles from '../haccp.module.css';
import type { HaccpEvent } from '../_data';
import { Pill } from './atoms';

interface GerechtRij {
    id: string;
    naam: string | null;
    actief: boolean | null;
}
interface Bron<T> {
    data: T[];
    loading: boolean;
    error: string | null;
    refetch: () => void;
}
/** Waar de keuzelijsten uit komen. Alleen het proefscherm geeft dit zelf mee. */
export interface InstapGegevens {
    klussen: Bron<KlusRij>;
    gerechten: Bron<GerechtRij>;
}

interface Props {
    onSelectEvent: (evt: HaccpEvent) => void;
    onOpenDossier: () => void;
    gegevens?: InstapGegevens;
}

const MONTH_NL = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];

export default function InstapView({ onSelectEvent, onOpenDossier, gegevens }: Props) {
    const [mode, setMode] = useState<'event' | 'dish' | null>(null);
    const [q, setQ] = useState('');
    const uitEvents = useSupabase<DbEvent>('events', []);
    const uitGerechten = useSupabase<GerechtRij>('gerechten', [], { columns: 'id,naam,actief' });
    const klussen: Bron<KlusRij> = gegevens?.klussen ?? { ...uitEvents, data: uitEvents.data as KlusRij[] };
    const gerechten: Bron<GerechtRij> = gegevens?.gerechten ?? uitGerechten;

    const today = new Date().toLocaleDateString('sv-SE');
    const upcoming = klussen.data
        .map(klusUitEvent)
        .filter((k) => k.date >= today)
        .sort((a, b) => a.date.localeCompare(b.date))
        .slice(0, 8);

    const filtered = gerechten.data.filter(
        (d) => d.actief !== false && d.naam?.toLowerCase().includes(q.trim().toLowerCase()),
    );

    const kiesGerecht = (d: GerechtRij) =>
        onSelectEvent({
            id: d.id,
            title: d.naam ?? '',
            date: today,
            dayLabel: toonDag(today),
            servingTime: '',
            servingHour: null,
            guests: null,
            type: 'Los gerecht',
            status: null,
            isDish: true,
        });

    return (
        <div style={{ maxWidth: 780, margin: '0 auto', paddingTop: 8 }}>
            <h2 className="chassis-titel" style={{ margin: '0 0 16px', fontSize: 22, textAlign: 'center' }}>Wat ga je vandaag loggen?</h2>

            <div
                className="haccp-instap-grid"
                style={{
                    display: 'grid',
                    gridTemplateColumns: '1fr 1fr',
                    gap: 14,
                    marginBottom: 28,
                }}
            >
                <div
                    className={`metal ${styles.instapCard} ${mode === 'event' ? styles.instapCardActive : ''}`}
                    onClick={() => setMode(mode === 'event' ? null : 'event')}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setMode(mode === 'event' ? null : 'event');
                        }
                    }}
                >
                    <div style={{ padding: '28px 24px', textAlign: 'center' }}>
                        <div className={styles.instapCardIcon}>
                            <Calendar size={24} color="var(--brand-gold)" />
                        </div>
                        <div
                            style={{
                                fontSize: 17,
                                fontWeight: 600,
                                fontFamily: 'var(--font-display)',
                                marginBottom: 5,
                            }}
                        >
                            Heel event
                        </div>
                        <div
                            style={{ fontSize: 12, color: 'var(--muted)', lineHeight: 1.5 }}
                        >
                            Selecteer een event — AI genereert checks voor alle gerechten tegelijk
                        </div>
                    </div>
                </div>

                <div
                    className={`metal ${styles.instapCard} ${mode === 'dish' ? styles.instapCardActive : ''}`}
                    onClick={() => setMode(mode === 'dish' ? null : 'dish')}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setMode(mode === 'dish' ? null : 'dish');
                        }
                    }}
                >
                    <div style={{ padding: '28px 24px', textAlign: 'center' }}>
                        <div className={styles.instapCardIcon}>
                            <ChefHat size={24} color="var(--brand-gold)" />
                        </div>
                        <div
                            style={{
                                fontSize: 17,
                                fontWeight: 600,
                                fontFamily: 'var(--font-display)',
                                marginBottom: 5,
                            }}
                        >
                            Los gerecht
                        </div>
                        <div
                            style={{ fontSize: 12, color: 'var(--muted)', lineHeight: 1.5 }}
                        >
                            Zoek een gerecht — log zonder event-context
                        </div>
                    </div>
                </div>
            </div>

            {mode === 'event' && (
                <div className={`metal ${styles.fadeUp}`} style={{ marginBottom: 20 }}>
                    <div
                        className="metal-head"
                        style={{ display: 'flex', alignItems: 'center', gap: 8 }}
                    >
                        <Calendar size={15} color="var(--brand-gold)" />
                        <span style={{ fontSize: 14, fontWeight: 600 }}>
                            Aankomende events
                        </span>
                    </div>
                    <div
                        style={{
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 6,
                            padding: 8,
                        }}
                    >
                        {upcoming.length === 0 && (
                            <Stand bron={klussen} laden="Klussen laden…" leeg="Er staan geen komende klussen in de agenda." />
                        )}
                        {upcoming.map((evt) => (
                            <div
                                key={evt.id}
                                className="metal"
                                role="button"
                                tabIndex={0}
                                onClick={() => onSelectEvent(evt)}
                                onKeyDown={(e) => {
                                    if (e.key === 'Enter' || e.key === ' ') {
                                        e.preventDefault();
                                        onSelectEvent(evt);
                                    }
                                }}
                                style={{ cursor: 'pointer' }}
                            >
                                <div
                                    style={{
                                        display: 'flex',
                                        gap: 14,
                                        alignItems: 'center',
                                        padding: 12,
                                    }}
                                >
                                    <div className={styles.dateChip}>
                                        <div className={styles.dateChipMon}>{MONTH_NL[Number(evt.date.slice(5, 7)) - 1]}</div>
                                        <div className={styles.dateChipDay}>{evt.date.slice(8, 10)}</div>
                                    </div>
                                    <div style={{ flex: 1, minWidth: 0 }}>
                                        <div
                                            style={{
                                                display: 'flex',
                                                alignItems: 'center',
                                                gap: 8,
                                                marginBottom: 2,
                                            }}
                                        >
                                            <span style={{ fontSize: 14, fontWeight: 600 }}>
                                                {evt.title}
                                            </span>
                                            {evt.status && (
                                                <Pill variant={evt.status === 'bevestigd' ? 'ok' : 'draft'}>
                                                    {evt.status}
                                                </Pill>
                                            )}
                                        </div>
                                        <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                                            {klusRegel(evt, evt.type)}
                                        </div>
                                    </div>
                                    <ChevronRight size={16} color="var(--muted)" />
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            )}

            {mode === 'dish' && (
                <div className={`metal ${styles.fadeUp}`} style={{ marginBottom: 20 }}>
                    <div style={{ padding: 16 }}>
                        <div style={{ position: 'relative', marginBottom: q ? 12 : 0 }}>
                            <Search
                                size={15}
                                color="var(--muted)"
                                style={{ position: 'absolute', left: 12, top: 11 }}
                            />
                            <input
                                className="input"
                                placeholder="Zoek gerecht…"
                                value={q}
                                onChange={(e) => setQ(e.target.value)}
                                autoFocus
                                style={{ paddingLeft: 36 }}
                            />
                        </div>
                        {q && (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                                {filtered.length === 0 && (
                                    <Stand bron={gerechten} laden="Gerechten laden…" leeg={<>Geen gerecht gevonden met &quot;{q}&quot;.</>} />
                                )}
                                {filtered.map((d) => (
                                    <div
                                        key={d.id}
                                        className={styles.dishSearchRow}
                                        onClick={() => kiesGerecht(d)}
                                        role="button"
                                        tabIndex={0}
                                        onKeyDown={(e) => {
                                            if (e.key === 'Enter' || e.key === ' ') {
                                                e.preventDefault();
                                                kiesGerecht(d);
                                            }
                                        }}
                                    >
                                        <ChefHat size={14} color="var(--muted)" />
                                        <span style={{ flex: 1, fontWeight: 500 }}>{d.naam}</span>
                                        <ChevronRight size={14} color="var(--muted)" />
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                </div>
            )}

            <div style={{ textAlign: 'center', marginTop: 8 }}>
                <button
                    type="button"
                    onClick={onOpenDossier}
                    className={styles.dossierLink}
                >
                    <FolderOpen size={14} />
                    Open NVWA-dossier archief
                    <ArrowRight size={12} />
                </button>
            </div>
        </div>
    );
}

/** Een lege lijst zegt waarom hij leeg is: nog bezig, mislukt, of er is echt niets. */
function Stand({ bron, laden, leeg }: { bron: Bron<unknown>; laden: string; leeg: ReactNode }) {
    return (
        <div style={{ padding: 14, fontSize: 13, color: 'var(--muted)', display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <span>{bron.loading ? laden : bron.error ? 'Het laden is niet gelukt.' : leeg}</span>
            {bron.error && !bron.loading && (
                <Button variant="ghost" size="sm" onClick={bron.refetch}>
                    Opnieuw proberen
                </Button>
            )}
        </div>
    );
}
