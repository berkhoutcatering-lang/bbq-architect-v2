'use client';
/* AangifteTab — Pillar #3 (Create / Must-be)
   Q-deadline-countdown + voorbereiding-checklist + BTW-concept generator.
   Geen AI in de loop — bedragen komen uit financeAnalytics.computeBtwAangifte(). */

import { useMemo, useState, useEffect, useCallback } from 'react';
import { Calendar, CheckCircle2, Circle, Download, ShieldCheck, FileText, AlertTriangle, Lock, Unlock, History } from 'lucide-react';
import MetallicCard from '@/components/MetallicCard';
import { fmt } from '@/lib/utils';
import {
    currentQuarterPeriod,
    computeBtwAangifte,
    computeBoekhoudChecks,
    type FactuurMin,
    type BonMin,
    type BtwAangifteRubrieken,
} from '@/lib/financeAnalytics';
import { metKassabonnen, type KassabonPerFactuur } from '@/lib/factuurBijKassabon';

interface Props {
    facturen: FactuurMin[];
    bonnen: Array<BonMin & {
        btw_laag_bedrag?: number | string;
        btw_hoog_bedrag?: number | string;
        ai_classify_status?: string;
        voorbelasting_bevestigd?: boolean | null;
        zakelijk_pct?: number | string | null;
    }>;
}

interface VastgezetteAangifte {
    id: string;
    jaar: number;
    kwartaal: number;
    periode_start: string;
    periode_eind: string;
    saldo: number;
    meta?: { facturen_count?: number; bonnen_count?: number; open_issues?: number };
    vastgezet_at: string;
}

export default function AangifteTab({ facturen, bonnen }: Props) {
    const period = useMemo(() => currentQuarterPeriod(), []);
    /* De bedragen komen van de server: die telt ook de kassa mee en leest
       dezelfde bronnen als het Boekhouder-scherm en "vastzetten". De lokale
       berekening (zonder kassa) is alleen een terugval zolang die laadt. */
    const lokaal = useMemo(() => computeBtwAangifte(facturen, bonnen, period), [facturen, bonnen, period]);
    const [server, setServer] = useState<BtwAangifteRubrieken | null>(null);
    const [serverFout, setServerFout] = useState<string | null>(null);
    /* Welke facturen bij een kassabon horen, weet alleen de server: die kan bij de kassa. */
    const [kassabonnen, setKassabonnen] = useState<KassabonPerFactuur>({});
    const rubrieken = server ?? lokaal;
    useEffect(() => {
        let actief = true;
        (async () => {
            try {
                const res = await fetch('/api/financien/btw-aangifte-concept', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    credentials: 'include',
                    body: JSON.stringify({ year: period.year, quarter: period.quarter }),
                });
                const body = await res.json().catch(() => ({}));
                if (!actief) return;
                if (!res.ok) { setServerFout(body.error || `HTTP ${res.status}`); return; }
                setServer(body.rubrieken);
                setKassabonnen(body.meta?.kassabonnen ?? {});
                setServerFout(body.meta?.kassa_fout ? `Kassaverkoop ontbreekt: ${body.meta.kassa_fout}` : null);
            } catch (e) {
                if (actief) setServerFout(e instanceof Error ? e.message : 'Laden mislukt');
            }
        })();
        return () => { actief = false; };
    }, [period, facturen, bonnen]);
    const [generating, setGenerating] = useState(false);
    const [generated, setGenerated] = useState<BtwAangifteRubrieken | null>(null);

    /* "Klopt het?"-controle — vangt fouten vóór de aangifte de deur uit gaat. */
    const checks = useMemo(() => computeBoekhoudChecks(metKassabonnen(facturen, kassabonnen), bonnen, period), [facturen, kassabonnen, bonnen, period]);
    const errorCount = checks.filter(c => c.severity === 'error').length;
    const warnCount = checks.filter(c => c.severity === 'warning').length;
    const allOk = errorCount === 0 && warnCount === 0;

    /* Historie: vastgezette kwartalen. */
    const [historie, setHistorie] = useState<VastgezetteAangifte[]>([]);
    const [locking, setLocking] = useState(false);
    const [vastFout, setVastFout] = useState<string | null>(null);

    const laadHistorie = useCallback(async () => {
        try {
            const res = await fetch('/api/financien/btw-aangifte', { credentials: 'include' });
            if (res.ok) {
                const body = await res.json();
                setHistorie(body.aangiftes || []);
            }
        } catch (e) { console.error('[aangifte] historie laden faalde', e); }
    }, []);

    useEffect(() => { laadHistorie(); }, [laadHistorie]);

    const huidigVastgezet = historie.find(h => h.jaar === period.year && h.kwartaal === period.quarter) || null;

    async function vastzetten() {
        if (errorCount > 0) return; /* niet vastzetten met openstaande fouten */
        setLocking(true); setVastFout(null);
        try {
            const post = (accepteer: boolean) => fetch('/api/financien/btw-aangifte', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'include',
                body: JSON.stringify({ year: period.year, quarter: period.quarter, accepteer_open_punten: accepteer }),
            });
            let res = await post(false);
            if (res.status === 409) {
                /* Nog BTW die wacht op bevestiging, of kassa onleesbaar: eerst zeggen hoeveel. */
                const body = await res.clone().json().catch(() => ({}));
                if (Array.isArray(body.open_punten)) {
                    const ok = window.confirm(
                        `Nog niet alles is verwerkt:\n\n• ${body.open_punten.join('\n• ')}\n\n`
                        + 'Vastzetten legt deze cijfers voorgoed vast. Toch vastzetten?',
                    );
                    if (!ok) return;
                    res = await post(true);
                }
            }
            if (!res.ok) {
                const body = await res.json().catch(() => ({}));
                throw new Error(body.error || `HTTP ${res.status}`);
            }
            await laadHistorie();
        } catch (e) {
            console.error('[aangifte] vastzetten faalde', e);
            setVastFout(e instanceof Error ? e.message : 'Vastzetten lukte niet.');
        } finally { setLocking(false); }
    }

    async function ontgrendel(id: string) {
        setLocking(true); setVastFout(null);
        try {
            const res = await fetch('/api/financien/btw-aangifte', {
                method: 'DELETE',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'include',
                body: JSON.stringify({ id }),
            });
            if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `HTTP ${res.status}`);
            await laadHistorie();
        } catch (e) {
            console.error('[aangifte] ontgrendelen faalde', e);
            setVastFout(e instanceof Error ? e.message : 'Ontgrendelen lukte niet.');
        } finally { setLocking(false); }
    }

    async function generateConcept() {
        setGenerating(true);
        try {
            const res = await fetch('/api/financien/btw-aangifte-concept', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ year: period.year, quarter: period.quarter }),
            });
            if (!res.ok) {
                const body = await res.json().catch(() => ({}));
                throw new Error(body.error || `HTTP ${res.status}`);
            }
            const body = await res.json();
            setGenerated(body.rubrieken);
        } catch (e) {
            console.error('[aangifte] generate failed', e);
        } finally {
            setGenerating(false);
        }
    }

    function downloadJSON() {
        const payload = {
            period,
            rubrieken: generated || rubrieken,
            generated_at: new Date().toISOString(),
            disclaimer: 'Concept-aangifte — boekhouder valideert en dient in.',
        };
        const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `btw-aangifte-concept-${period.year}Q${period.quarter}.json`;
        a.click();
        URL.revokeObjectURL(url);
    }

    const isOverdue = period.days_until_deadline < 0;
    const isUrgent = period.days_until_deadline >= 0 && period.days_until_deadline <= 14;

    return (
        <div data-testid="aangifte-tab">
            {/* Deadline countdown banner */}
            <div
                style={{
                    marginTop: 16,
                    padding: '18px 22px',
                    background: isOverdue
                        ? 'linear-gradient(135deg, rgba(239,68,68,.1), rgba(239,68,68,.04))'
                        : isUrgent
                            ? 'linear-gradient(135deg, rgba(245,158,11,.1), rgba(245,158,11,.04))'
                            : 'linear-gradient(135deg, rgba(96,165,250,.06), rgba(96,165,250,.02))',
                    border: `1px solid ${isOverdue ? 'rgba(239,68,68,.3)' : isUrgent ? 'rgba(245,158,11,.3)' : 'rgba(96,165,250,.18)'}`,
                    borderRadius: 14,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 14,
                    marginBottom: 20,
                }}
            >
                <div style={{ width: 44, height: 44, borderRadius: 12, background: isOverdue ? 'rgba(239,68,68,.15)' : isUrgent ? 'rgba(245,158,11,.15)' : 'rgba(96,165,250,.12)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                    <Calendar size={20} color={isOverdue ? 'var(--red)' : isUrgent ? 'var(--amber)' : 'var(--blue)'} />
                </div>
                <div style={{ flex: 1 }}>
                    <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--text)' }}>
                        Q{period.quarter} {period.year} BTW-aangifte
                    </div>
                    <div style={{ fontSize: 13, color: 'var(--muted)', marginTop: 2 }}>
                        {isOverdue
                            ? `${Math.abs(period.days_until_deadline)} dagen verlopen — direct indienen, boete €68 + 3% rente`
                            : isUrgent
                                ? `Nog ${period.days_until_deadline} dagen tot deadline ${period.deadline}`
                                : `Deadline ${period.deadline} (over ${period.days_until_deadline} dagen)`}
                        <span style={{ marginLeft: 12, color: 'var(--muted-weak, #888)' }}>
                            periode: {period.start_date} — {period.end_date}
                        </span>
                    </div>
                </div>
                <div style={{ textAlign: 'right' }}>
                    <div style={{ fontSize: 22, fontWeight: 700, color: rubrieken.saldo >= 0 ? 'var(--red)' : 'var(--green)', fontVariantNumeric: 'tabular-nums' }}>
                        {rubrieken.saldo >= 0 ? fmt(rubrieken.saldo) : '+' + fmt(Math.abs(rubrieken.saldo))}
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--muted)' }}>{rubrieken.saldo >= 0 ? 'te betalen' : 'terug te vorderen'}</div>
                </div>
            </div>

            {/* Two-column: "Klopt het?"-controle + rubrieken */}
            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1.2fr)', gap: 16 }}>
                {/* Klopt het?-controle */}
                <MetallicCard hover={false}>
                    <div className="panel-head">
                        <h3>Klopt het?</h3>
                        <span style={{ fontSize: 12, fontWeight: 600, color: errorCount ? 'var(--red)' : warnCount ? 'var(--amber)' : 'var(--green)' }}>
                            {allOk ? 'Alles in orde' : errorCount ? `${errorCount} te fixen` : `${warnCount} om te checken`}
                        </span>
                    </div>
                    <div style={{ padding: 4 }}>
                        {checks.map(item => {
                            const isOk = item.severity === 'ok';
                            const isError = item.severity === 'error';
                            const tone = isError ? 'var(--red)' : 'var(--amber)';
                            return (
                                <div
                                    key={item.id}
                                    data-testid={`aangifte-check-${item.id}`}
                                    style={{
                                        display: 'flex',
                                        alignItems: 'flex-start',
                                        gap: 12,
                                        padding: '12px 16px',
                                        borderBottom: '1px solid var(--border)',
                                    }}
                                >
                                    {isOk
                                        ? <CheckCircle2 size={18} color="var(--green)" style={{ flexShrink: 0, marginTop: 1 }} />
                                        : <Circle size={18} color={tone} style={{ flexShrink: 0, marginTop: 1 }} />
                                    }
                                    <div style={{ flex: 1 }}>
                                        <div style={{ fontSize: 13, fontWeight: 600, color: isOk ? 'var(--muted)' : 'var(--text)' }}>
                                            {item.label}
                                        </div>
                                        <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 2 }}>
                                            {item.detail}
                                        </div>
                                        {!isOk && item.refs && item.refs.length > 0 && (
                                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 6 }}>
                                                {item.refs.map(ref => (
                                                    <span key={ref} style={{ fontSize: 10, fontWeight: 600, color: tone, background: 'rgba(130,130,130,.08)', border: `1px solid ${tone}`, padding: '1px 7px', borderRadius: 999, fontVariantNumeric: 'tabular-nums' }}>
                                                        {ref}
                                                    </span>
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                    {isError && (
                                        <AlertTriangle size={14} color={tone} style={{ flexShrink: 0, marginTop: 2 }} />
                                    )}
                                </div>
                            );
                        })}
                    </div>
                </MetallicCard>

                {/* Rubrieken preview */}
                <MetallicCard hover={false}>
                    <div className="panel-head">
                        <h3 style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <FileText size={12} style={{ color: 'var(--brand)' }} /> Concept-rubrieken
                        </h3>
                        {!server && !serverFout && (
                            <span style={{ fontSize: 10, color: 'var(--muted)' }}>voorlopig, zonder kassa — laden…</span>
                        )}
                        {serverFout && (
                            <span style={{ fontSize: 11, color: 'var(--red)' }} title={serverFout}>{server ? serverFout : `Server-berekening mislukt — dit is zonder kassa: ${serverFout}`}</span>
                        )}
                        <span style={{ fontSize: 10, fontWeight: 600, color: 'var(--muted)', background: 'rgba(130,130,130,.08)', padding: '2px 8px', borderRadius: 999, border: '1px solid var(--border)' }}>
                            <ShieldCheck size={9} style={{ display: 'inline', verticalAlign: 'middle', marginRight: 3 }} /> Boekhouder beslist
                        </span>
                    </div>
                    <div className="tbl-wrap">
                        <table className="tbl">
                            <tbody>
                                <tr>
                                    <td style={{ width: 60, fontWeight: 700, fontFamily: 'var(--font-mono, ui-monospace)' }}>1a</td>
                                    <td>Hoog tarief (21%)</td>
                                    <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums', color: 'var(--muted)' }}>{fmt(rubrieken.rubriek_1a.omzet)}</td>
                                    <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}>{fmt(rubrieken.rubriek_1a.btw)}</td>
                                </tr>
                                <tr>
                                    <td style={{ fontWeight: 700, fontFamily: 'var(--font-mono, ui-monospace)' }}>1b</td>
                                    <td>Laag tarief (9%)</td>
                                    <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums', color: 'var(--muted)' }}>{fmt(rubrieken.rubriek_1b.omzet)}</td>
                                    <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}>{fmt(rubrieken.rubriek_1b.btw)}</td>
                                </tr>
                                {rubrieken.kassa.regels > 0 && (
                                    <tr>
                                        <td />
                                        <td colSpan={3} style={{ color: 'var(--muted)', fontSize: 12 }}>
                                            Waarvan kassa: {fmt(rubrieken.kassa.omzet_laag + rubrieken.kassa.omzet_hoog)} omzet,{' '}
                                            {fmt(rubrieken.kassa.btw_laag + rubrieken.kassa.btw_hoog)} BTW ({rubrieken.kassa.regels} regels)
                                        </td>
                                    </tr>
                                )}
                                {(rubrieken.rubriek_4a.omzet !== 0 || rubrieken.rubriek_4a.btw !== 0) && (
                                    <tr>
                                        <td style={{ fontWeight: 700, fontFamily: 'var(--font-mono, ui-monospace)' }}>4a</td>
                                        <td>Verlegd, buiten EU</td>
                                        <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums', color: 'var(--muted)' }}>{fmt(rubrieken.rubriek_4a.omzet)}</td>
                                        <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}>{fmt(rubrieken.rubriek_4a.btw)}</td>
                                    </tr>
                                )}
                                {(rubrieken.rubriek_4b.omzet !== 0 || rubrieken.rubriek_4b.btw !== 0) && (
                                    <tr>
                                        <td style={{ fontWeight: 700, fontFamily: 'var(--font-mono, ui-monospace)' }}>4b</td>
                                        <td>Verlegd, binnen EU</td>
                                        <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums', color: 'var(--muted)' }}>{fmt(rubrieken.rubriek_4b.omzet)}</td>
                                        <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}>{fmt(rubrieken.rubriek_4b.btw)}</td>
                                    </tr>
                                )}
                                <tr style={{ background: 'rgba(130,130,130,.04)' }}>
                                    <td style={{ fontWeight: 700, fontFamily: 'var(--font-mono, ui-monospace)' }}>5a</td>
                                    <td colSpan={2} style={{ color: 'var(--muted)' }}>Verschuldigde BTW (1a + 1b + 4a + 4b)</td>
                                    <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums', fontWeight: 700, color: 'var(--brand)' }}>{fmt(rubrieken.rubriek_5a)}</td>
                                </tr>
                                <tr>
                                    <td style={{ fontWeight: 700, fontFamily: 'var(--font-mono, ui-monospace)' }}>5b</td>
                                    <td colSpan={2}>Voorbelasting (bevestigde bonnen)</td>
                                    <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums', fontWeight: 700, color: 'var(--green)' }}>−{fmt(rubrieken.rubriek_5b)}</td>
                                </tr>
                                {rubrieken.voorbelasting_onbevestigd > 0 && (
                                    <tr>
                                        <td />
                                        <td colSpan={2} style={{ color: 'var(--muted)', fontSize: 12 }}>
                                            Nog niet meegeteld — {rubrieken.voorbelasting_onbevestigd_count} bon
                                            {rubrieken.voorbelasting_onbevestigd_count === 1 ? '' : 'nen'} wacht
                                            {rubrieken.voorbelasting_onbevestigd_count === 1 ? '' : 'en'} op bevestiging
                                        </td>
                                        <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums', fontSize: 12, color: 'var(--muted)' }}>
                                            ({fmt(rubrieken.voorbelasting_onbevestigd)})
                                        </td>
                                    </tr>
                                )}
                                <tr style={{ background: 'rgba(167,139,250,.04)' }}>
                                    <td colSpan={3} style={{ fontWeight: 700 }}>Saldo</td>
                                    <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums', fontWeight: 700, fontSize: 16, color: rubrieken.saldo >= 0 ? 'var(--brand)' : 'var(--green)' }}>
                                        {rubrieken.saldo >= 0 ? fmt(rubrieken.saldo) : '+' + fmt(Math.abs(rubrieken.saldo))}
                                    </td>
                                </tr>
                            </tbody>
                        </table>
                    </div>
                </MetallicCard>

                {/* Handmatig verwerken — regels die niet automatisch in een rubriek passen.
                    Deze stonden eerder nergens: een 0%-regel viel stil buiten de aangifte.
                    Een zichtbare lijst is veiliger dan een stil verkeerd totaal. */}
                {rubrieken.gaten.length > 0 && (
                    <div style={{ marginTop: 16 }}>
                        <MetallicCard hover={false}>
                            <div className="panel-head">
                                <h3 style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                    <AlertTriangle size={12} style={{ color: 'var(--amber, #d97706)' }} /> Handmatig verwerken
                                </h3>
                                <span style={{ fontSize: 12, color: 'var(--muted)', fontVariantNumeric: 'tabular-nums' }}>
                                    {rubrieken.gaten.length} regel{rubrieken.gaten.length === 1 ? '' : 's'} · {fmt(rubrieken.gaten_bedrag)}
                                </span>
                            </div>
                            <div style={{ padding: '0 22px 8px', fontSize: 12, color: 'var(--muted)', lineHeight: 1.5 }}>
                                Deze regels zitten <strong>niet</strong> in de bedragen hierboven. De rubrieken
                                1c, 1d, 1e en 3c bestaan nog niet in dit systeem, en bij 0% ligt de
                                reden (verlegd, export, EU-levering, vrijgesteld) niet vast in de data. Fout
                                raden maakt de aangifte te hoog of te laag — dus wordt er niet geraden.
                            </div>
                            <div className="tbl-wrap">
                                <table className="tbl">
                                    <tbody>
                                        {rubrieken.gaten.map((g, i) => (
                                            <tr key={`${g.referentie}-${i}`}>
                                                <td style={{ width: 110, fontFamily: 'var(--font-mono, ui-monospace)', fontSize: 12 }}>{g.referentie}</td>
                                                <td style={{ width: 90, color: 'var(--muted)', fontSize: 12 }}>{g.datum}</td>
                                                <td>
                                                    <div style={{ fontSize: 13 }}>{g.omschrijving}</div>
                                                    <div style={{ fontSize: 11, color: 'var(--muted)' }}>{g.reden}</div>
                                                </td>
                                                <td style={{ width: 60, textAlign: 'right', fontSize: 12, color: 'var(--muted)' }}>
                                                    {g.pct === null ? '—' : `${g.pct}%`}
                                                </td>
                                                <td style={{ width: 110, textAlign: 'right', fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}>
                                                    {fmt(g.bedrag)}
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </MetallicCard>
                    </div>
                )}
            </div>

            {/* Generate concept actions */}
            <div style={{ marginTop: 16, padding: '18px 22px', background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 14 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                    <div style={{ flex: 1 }}>
                        <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 2 }}>Concept genereren voor boekhouder</div>
                        <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                            JSON-export met alle 6 rubrieken + bron-facturen + bonnen. Importeer direct in boekhouder-software.
                        </div>
                    </div>
                    <button
                        data-testid="aangifte-generate-btn"
                        onClick={generateConcept}
                        disabled={generating}
                        className="btn btn-brand"
                        style={{ minHeight: 44, display: 'inline-flex', alignItems: 'center', gap: 6, opacity: generating ? 0.6 : 1 }}
                    >
                        {generating ? 'Genereren…' : 'Genereer concept'}
                    </button>
                    <button
                        data-testid="aangifte-download-json"
                        onClick={downloadJSON}
                        className="btn btn-ghost"
                        style={{ minHeight: 44, display: 'inline-flex', alignItems: 'center', gap: 6 }}
                    >
                        <Download size={14} /> Download JSON
                    </button>
                    <a
                        data-testid="aangifte-download-xaf"
                        href={`/api/financien/auditfile?year=${period.year}`}
                        className="btn btn-ghost"
                        style={{ minHeight: 44, display: 'inline-flex', alignItems: 'center', gap: 6, textDecoration: 'none' }}
                        title={`Auditfile (XAF 4.0) van heel ${period.year} — leest in bij Exact, SnelStart, Twinfield, AFAS`}
                    >
                        <FileText size={14} /> Auditfile {period.year}
                    </a>
                </div>
                {generated && (
                    <div style={{ marginTop: 12, padding: '10px 14px', background: 'rgba(34,197,94,.06)', border: '1px solid rgba(34,197,94,.2)', borderRadius: 8, fontSize: 12, color: 'var(--green)' }}>
                        ✓ Concept gegenereerd via server — bedragen geverifieerd. Saldo: <strong>{fmt(generated.saldo)}</strong>
                    </div>
                )}
            </div>

            {/* Vastzetten / vergrendeld-status */}
            <div style={{ marginTop: 16, padding: '18px 22px', background: huidigVastgezet ? 'rgba(34,197,94,.05)' : 'var(--bg)', border: `1px solid ${huidigVastgezet ? 'rgba(34,197,94,.25)' : 'var(--border)'}`, borderRadius: 14 }}>
                {huidigVastgezet ? (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                        <div style={{ width: 40, height: 40, borderRadius: 11, background: 'rgba(34,197,94,.12)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                            <Lock size={18} color="var(--green)" />
                        </div>
                        <div style={{ flex: 1 }}>
                            <div style={{ fontSize: 14, fontWeight: 700 }}>Q{period.quarter} {period.year} is vastgezet</div>
                            <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 2 }}>
                                Vastgezet op {new Date(huidigVastgezet.vastgezet_at).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', year: 'numeric' })}. De cijfers zijn bevroren en veranderen niet meer mee.
                            </div>
                        </div>
                        <button
                            data-testid="aangifte-ontgrendel-huidig"
                            onClick={() => ontgrendel(huidigVastgezet.id)}
                            disabled={locking}
                            className="btn btn-ghost"
                            style={{ minHeight: 40, display: 'inline-flex', alignItems: 'center', gap: 6, opacity: locking ? 0.6 : 1 }}
                        >
                            <Unlock size={14} /> Ontgrendelen
                        </button>
                    </div>
                ) : (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                        <div style={{ flex: 1 }}>
                            <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 2 }}>Kwartaal vastzetten</div>
                            <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                                {errorCount > 0
                                    ? `Los eerst de ${errorCount} fout${errorCount > 1 ? 'en' : ''} bij "Klopt het?" op — dan kun je vastzetten.`
                                    : 'Bevriest de cijfers van dit kwartaal als momentopname, zodat je aangifte terugvindbaar blijft en niet meer verandert.'}
                            </div>
                        </div>
                        <button
                            data-testid="aangifte-vastzetten-btn"
                            onClick={vastzetten}
                            disabled={locking || errorCount > 0}
                            className="btn btn-brand"
                            style={{ minHeight: 44, display: 'inline-flex', alignItems: 'center', gap: 6, opacity: (locking || errorCount > 0) ? 0.5 : 1 }}
                        >
                            <Lock size={14} /> {locking ? 'Vastzetten…' : 'Vastzetten'}
                        </button>
                    </div>
                )}
            </div>

            {vastFout && <p role="alert" style={{ marginTop: 10, fontSize: 14, color: 'var(--status-danger-text)' }}>{vastFout}</p>}

            {/* Historie — vastgezette kwartalen */}
            {historie.length > 0 && (
                <div style={{ marginTop: 16 }}>
                <MetallicCard hover={false}>
                    <div className="panel-head">
                        <h3 style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <History size={13} style={{ color: 'var(--brand)' }} /> Vastgezette aangiftes
                        </h3>
                        <span style={{ fontSize: 12, color: 'var(--muted)' }}>{historie.length}</span>
                    </div>
                    <div className="tbl-wrap">
                        <table className="tbl" data-testid="aangifte-historie">
                            <tbody>
                                {historie.map(h => (
                                    <tr key={h.id}>
                                        <td style={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>Q{h.kwartaal} {h.jaar}</td>
                                        <td style={{ color: 'var(--muted)', fontSize: 12 }}>{h.periode_start} — {h.periode_eind}</td>
                                        <td style={{ color: 'var(--muted)', fontSize: 12 }}>
                                            {new Date(h.vastgezet_at).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', year: 'numeric' })}
                                            {h.meta?.open_issues ? <span style={{ color: 'var(--amber)', marginLeft: 8 }}>⚠ {h.meta.open_issues} openstaand</span> : null}
                                        </td>
                                        <td style={{ textAlign: 'right', fontWeight: 700, fontVariantNumeric: 'tabular-nums', color: h.saldo >= 0 ? 'var(--brand)' : 'var(--green)' }}>
                                            {h.saldo >= 0 ? fmt(h.saldo) : '+' + fmt(Math.abs(h.saldo))}
                                        </td>
                                        <td style={{ textAlign: 'right', width: 44 }}>
                                            <button
                                                onClick={() => ontgrendel(h.id)}
                                                disabled={locking}
                                                title="Ontgrendelen"
                                                className="btn btn-ghost"
                                                style={{ padding: '4px 8px', minHeight: 30 }}
                                            >
                                                <Unlock size={12} />
                                            </button>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </MetallicCard>
                </div>
            )}

            {/* Permanent disclaimer */}
            <div style={{ marginTop: 16, display: 'flex', alignItems: 'flex-start', gap: 10, padding: '12px 16px', background: 'rgba(244,114,182,.06)', border: '1px solid rgba(244,114,182,.18)', borderRadius: 10 }}>
                <ShieldCheck size={14} color="#f472b6" style={{ marginTop: 1, flexShrink: 0 }} />
                <div style={{ fontSize: 12, color: 'var(--muted)', lineHeight: 1.6 }}>
                    Dit is een <strong style={{ color: 'var(--text)' }}>concept</strong> obv betaalde facturen + bonnen-voorbelasting.
                    Bedragen zijn server-berekend, geen AI in de loop. Je boekhouder valideert posten zoals 2a (B2B verlegd) en 3a/3b (export EU/buiten EU) die we hier niet auto-vullen.
                </div>
            </div>
        </div>
    );
}
