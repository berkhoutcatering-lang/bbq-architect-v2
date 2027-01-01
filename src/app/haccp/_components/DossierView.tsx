'use client';

import { useState } from 'react';
import {
    AlertTriangle,
    CheckCircle2,
    CircleDashed,
    ClipboardCheck,
    ClipboardList,
    ShieldCheck,
    Download,
    ArrowLeft,
    TrendingUp,
    Archive,
} from 'lucide-react';

import Button from '@/components/Button';
import { Leeg } from '@/components/werkblad/Werkblad';
import { klusRegel, maakDossier, type ArchiefDossier } from '@/lib/haccp/metingen';
import { downloadNvwaHaccpPdf } from '@/lib/haccpPdf';
import { useOrg } from '@/lib/OrgContext';
import styles from '../haccp.module.css';
import type { HaccpCheck, HaccpEvent, HaccpLogEntry } from '../_data';
import ArchiefLijst from './ArchiefLijst';
import { Pill, StatTile, TypeBadge } from './atoms';
import TrendView from './TrendView';

interface Props {
    /** null als het archief is geopend zonder eerst een klus te kiezen. */
    event: HaccpEvent | null;
    checks: HaccpCheck[];
    logEntries: Record<string, HaccpLogEntry>;
    archiveMode: boolean;
    archiveTab?: 'archive' | 'trends';
    onArchiveTabChange?: (tab: 'archive' | 'trends') => void;
    onBack: () => void;
}

export default function DossierView({
    event,
    checks,
    logEntries,
    archiveMode,
    archiveTab = 'archive',
    onArchiveTabChange,
    onBack,
}: Props) {
    const [gekozen, setGekozen] = useState<ArchiefDossier | null>(null);

    if (archiveMode && gekozen) {
        return <Dossier {...gekozen} alleenMetingen onBack={() => setGekozen(null)} />;
    }
    if (archiveMode) {
        return (
            <div style={{ maxWidth: 1100, margin: '0 auto' }}>
                <div
                    style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        marginBottom: 20,
                        flexWrap: 'wrap',
                        gap: 12,
                    }}
                >
                    <div>
                        <div className="eyebrow" style={{ marginBottom: 4 }}>
                            NVWA-DOSSIER
                        </div>
                        <h2
                            style={{
                                fontFamily: 'var(--font-display)',
                                fontWeight: 300,
                                fontSize: 22,
                                margin: 0,
                            }}
                        >
                            HACCP {archiveTab === 'trends' ? 'Trends' : 'Archief'}
                        </h2>
                    </div>
                    <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                        {/* v3 SOTA-tab: Trend-review naast Archief */}
                        <div
                            style={{
                                display: 'inline-flex',
                                background: 'rgba(130,130,130,0.06)',
                                border: '1px solid var(--border)',
                                borderRadius: 8,
                                padding: 2,
                            }}
                        >
                            <button
                                type="button"
                                onClick={() => onArchiveTabChange?.('archive')}
                                style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: 5,
                                    padding: '6px 10px',
                                    borderRadius: 6,
                                    fontSize: 12,
                                    fontWeight: 600,
                                    border: 'none',
                                    cursor: 'pointer',
                                    background: archiveTab === 'archive' ? 'var(--brand)' : 'transparent',
                                    color: archiveTab === 'archive' ? '#000' : 'var(--muted)',
                                }}
                            >
                                <Archive size={12} />
                                Archief
                            </button>
                            <button
                                type="button"
                                onClick={() => onArchiveTabChange?.('trends')}
                                style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: 5,
                                    padding: '6px 10px',
                                    borderRadius: 6,
                                    fontSize: 12,
                                    fontWeight: 600,
                                    border: 'none',
                                    cursor: 'pointer',
                                    background: archiveTab === 'trends' ? 'var(--brand)' : 'transparent',
                                    color: archiveTab === 'trends' ? '#000' : 'var(--muted)',
                                }}
                            >
                                <TrendingUp size={12} />
                                Trends
                            </button>
                        </div>
                        <Button
                            variant="ghost"
                            icon={<ArrowLeft size={13} />}
                            onClick={onBack}
                        >
                            Terug
                        </Button>
                    </div>
                </div>

                {archiveTab === 'trends' && <TrendView />}
                {archiveTab === 'archive' && <ArchiefLijst onOpen={setGekozen} />}
            </div>
        );
    }
    return <Dossier event={event} checks={checks} logEntries={logEntries} />;
}

function Dossier({
    event,
    checks,
    logEntries,
    alleenMetingen = false,
    onBack,
}: {
    event: HaccpEvent | null;
    checks: HaccpCheck[];
    logEntries: Record<string, HaccpLogEntry>;
    /** Uit het archief: alleen de metingen zijn bekend, niet wat er gepland was. */
    alleenMetingen?: boolean;
    onBack?: () => void;
}) {
    const { organization } = useOrg();
    const { regels, ingevuld, nietIngevuld, afwijkingen } = maakDossier(checks, logEntries);

    if (!event || ingevuld === 0) {
        return (
            <Leeg
                icoon={<ClipboardList size={26} />}
                titel="Er is nog niets gemeten"
                tekst="Vul bij Loggen minstens één controle in, dan verschijnt hier het dossier."
            />
        );
    }

    const download = () => downloadNvwaHaccpPdf({ event, checks, logEntries, orgName: organization?.name || undefined, alleenMetingen });

    return (
        <div style={{ maxWidth: 1100, margin: '0 auto' }}>
            {afwijkingen > 0 && (
                <div
                    className={`${styles.anomalyBanner} ${styles.fadeUp}`}
                    style={{ marginBottom: 20 }}
                >
                    <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
                        <AlertTriangle size={20} color="var(--amber)" />
                        <div style={{ flex: 1 }}>
                            <div
                                style={{
                                    fontSize: 15,
                                    fontWeight: 700,
                                    color: 'var(--amber)',
                                }}
                            >
                                {afwijkingen} afwijking{afwijkingen > 1 ? 'en' : ''}
                            </div>
                            {regels.filter((r) => r.entry?.status === 'afwijking').map(({ check: c, entry }) => (
                                <div
                                    key={c.id}
                                    style={{
                                        fontSize: 12,
                                        color: 'var(--muted)',
                                        marginTop: 3,
                                    }}
                                >
                                    <strong>{c.label}:</strong> {entry?.anomaly ?? `${entry?.val}${c.target ? `, norm ${c.target}` : ''}`}
                                </div>
                            ))}
                        </div>
                    </div>
                    <div
                        style={{
                            fontSize: 10,
                            color: 'var(--muted)',
                            marginTop: 10,
                            borderTop: '1px solid rgba(245,158,11,.2)',
                            paddingTop: 8,
                            display: 'flex',
                            alignItems: 'center',
                            gap: 6,
                        }}
                    >
                        <ShieldCheck size={10} />
                        De gemeten waarden staan er zoals ze zijn ingevoerd.
                    </div>
                </div>
            )}

            <div
                style={{
                    display: 'flex',
                    alignItems: 'flex-end',
                    justifyContent: 'space-between',
                    marginBottom: 20,
                    flexWrap: 'wrap',
                    gap: 12,
                }}
            >
                <div>
                    <div className="eyebrow" style={{ marginBottom: 4 }}>
                        NVWA-DOSSIER
                    </div>
                    <h2
                        style={{
                            fontFamily: 'var(--font-display)',
                            fontWeight: 300,
                            fontSize: 22,
                            margin: 0,
                        }}
                    >
                        {event.title}
                    </h2>
                    <div
                        style={{ fontSize: 12, color: 'var(--muted)', marginTop: 4 }}
                    >
                        {klusRegel(event, event.dayLabel)}
                    </div>
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                    {onBack && (
                        <Button
                            variant="ghost"
                            icon={<ArrowLeft size={13} />}
                            onClick={onBack}
                        >
                            Terug
                        </Button>
                    )}
                    <Button
                        variant="ghost"
                        icon={<Download size={13} />}
                        onClick={download}
                    >
                        PDF exporteren
                    </Button>
                </div>
            </div>

            <div
                style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))',
                    gap: 12,
                    marginBottom: 24,
                }}
            >
                <StatTile
                    label={alleenMetingen ? 'Metingen' : 'Controles'}
                    value={regels.length}
                    icon={<ClipboardCheck size={16} color="var(--brand-gold)" />}
                />
                {!alleenMetingen && (
                    <StatTile
                        label="Ingevuld"
                        value={ingevuld}
                        icon={<CheckCircle2 size={16} color="var(--muted)" />}
                    />
                )}
                <StatTile
                    label="Afwijkingen"
                    value={afwijkingen}
                    tone={afwijkingen > 0 ? 'warn' : undefined}
                    icon={<AlertTriangle size={16} color={afwijkingen > 0 ? 'var(--amber)' : 'var(--muted)'} />}
                />
                {!alleenMetingen && (
                    <StatTile
                        label="Niet ingevuld"
                        value={nietIngevuld}
                        tone={nietIngevuld > 0 ? 'warn' : undefined}
                        icon={<CircleDashed size={16} color={nietIngevuld > 0 ? 'var(--amber)' : 'var(--muted)'} />}
                    />
                )}
            </div>

            <div className="metal" style={{ marginBottom: 24 }}>
                <div
                    className="metal-head"
                    style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                    }}
                >
                    <span style={{ fontSize: 14, fontWeight: 600 }}>
                        Registratie-overzicht
                    </span>
                    <span style={{ fontSize: 11, color: 'var(--muted)' }}>
                        {alleenMetingen ? 'Alleen metingen, geen overgeslagen controles' : `${ingevuld} van ${regels.length} ingevuld`}
                    </span>
                </div>
                <div className="tbl-wrap">
                    <table className={styles.dossierTable} style={{ minWidth: alleenMetingen ? 640 : 860 }}>
                        <thead>
                            <tr>
                                <th style={{ width: 28 }}>#</th>
                                <th style={{ minWidth: 130 }}>Check</th>
                                <th style={{ width: 90 }}>Type</th>
                                {!alleenMetingen && <th style={{ width: 100 }}>Norm</th>}
                                {!alleenMetingen && <th style={{ width: 56 }}>Gepland</th>}
                                <th style={{ width: 56 }}>Gemeten</th>
                                <th style={{ width: 80 }}>Waarde</th>
                                <th style={{ width: 110 }}>Status</th>
                                <th style={{ width: 90 }}>Door</th>
                            </tr>
                        </thead>
                        <tbody>
                            {regels.map(({ check: c, entry }, i) => {
                                return (
                                    <tr
                                        key={c.id}
                                        className={
                                            entry?.status === 'afwijking'
                                                ? styles.dossierRowAnom
                                                : ''
                                        }
                                    >
                                        <td style={{ fontVariantNumeric: 'tabular-nums' }}>
                                            {i + 1}
                                        </td>
                                        <td style={{ fontWeight: 500 }}>{c.label}</td>
                                        <td>
                                            <TypeBadge type={c.type} />
                                        </td>
                                        {!alleenMetingen && (
                                            <td
                                                style={{
                                                    fontFamily: 'var(--font-mono)',
                                                    fontSize: 11,
                                                }}
                                            >
                                                {c.target}
                                            </td>
                                        )}
                                        {!alleenMetingen && (
                                            <td style={{ fontVariantNumeric: 'tabular-nums' }}>
                                                {c.time || '—'}
                                            </td>
                                        )}
                                        <td style={{ fontVariantNumeric: 'tabular-nums' }}>
                                            {entry?.at || '—'}
                                        </td>
                                        <td
                                            style={{
                                                fontVariantNumeric: 'tabular-nums',
                                                fontWeight: 600,
                                            }}
                                        >
                                            {entry?.val || '—'}
                                        </td>
                                        <td style={{ whiteSpace: 'nowrap' }}>
                                            {entry?.status === 'ok' && (
                                                <Pill
                                                    variant="ok"
                                                    icon={<CheckCircle2 size={10} />}
                                                >
                                                    OK
                                                </Pill>
                                            )}
                                            {entry?.status === 'afwijking' && (
                                                <Pill
                                                    variant="danger"
                                                    icon={<AlertTriangle size={10} />}
                                                >
                                                    Afwijking
                                                </Pill>
                                            )}
                                            {entry?.status === 'genoteerd' && <Pill variant="draft">Genoteerd</Pill>}
                                            {!entry && <Pill variant="optie">Niet ingevuld</Pill>}
                                        </td>
                                        <td style={{ fontSize: 12, color: 'var(--muted)' }}>
                                            {entry?.by || '—'}
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            </div>

            <div
                style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: 12,
                }}
            >
                <div
                    style={{
                        fontSize: 11,
                        color: 'var(--muted)',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6,
                    }}
                >
                    <ShieldCheck size={12} />
                    {alleenMetingen
                        ? 'Elke meting is door een ingelogde gebruiker bevestigd. Controles die zijn overgeslagen staan hier niet bij.'
                        : 'Elke meting is door een ingelogde gebruiker bevestigd.'}
                </div>
                <Button
                    variant="brand"
                    icon={<Download size={13} />}
                    onClick={download}
                >
                    NVWA-rapport downloaden
                </Button>
            </div>
        </div>
    );
}
