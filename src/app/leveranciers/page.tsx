/* eslint-disable @typescript-eslint/no-explicit-any */
'use client';
/**
 * /leveranciers — Leveranciers-management hub.
 *
 * Lijst van alle actieve leveranciers + "+ Toevoegen" wizard met 4 import-paden.
 * Per leverancier: status, # producten, laatste sync, "Sync nu"-knop (extension-flow).
 *
 * Pillar #1 — wizard maakt het self-service: Sam voegt zelf nieuwe leveranciers
 * toe zonder dat ik er iets aan hoef te bouwen, ook voor onbekende portals.
 */

import React, { useEffect, useState, useCallback } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import { useToast } from '@/components/Toast';
import { useConfirm } from '@/components/ConfirmDialog';
import { RequireTier } from '@/components/PaywallPrompt';
import Link from 'next/link';
import {
    Camera, Plus, Search, Store, AlertTriangle, Loader2, Trash2, RefreshCw, X, History,
    Globe, Mail, Upload, PenTool, ChevronRight, Sparkles, ExternalLink, Chrome, FileText, Clock, Package, Fingerprint,
} from 'lucide-react';
import ExtensionConnectPanel from './_components/ExtensionConnectPanel';
import LeverancierReviewSheet from './_components/LeverancierReviewSheet';
import NummersLade from './_components/NummersLade';
import MargeAlertBanner from '@/components/voorraad/MargeAlertBanner';
import { useBonScan } from '@/components/voorraad/useBonScan';
import Button from '@/components/Button';
import { useBewaard } from '@/lib/useBewaard';
import { Werkblad, WerkbladKop, Tafel, Werkbalk, FilterChips, Lijst, Rij, Label, Leeg, Melding, MeerMenu, type MeerItem } from '@/components/werkblad/Werkblad';

const GOLD = '#eab750';

interface Leverancier {
    id: number;
    naam: string;
    type: string | null;
    contact: string | null;
    email: string | null;
    tel: string | null;
    import_method: 'extension' | 'email_in' | 'csv' | 'manual' | null;
    portal_url: string | null;
    portal_hint: string | null;
    last_sync_at: string | null;
    last_sync_status: 'never' | 'running' | 'completed' | 'partial' | 'failed' | null;
    products_count: number;
    notes: string | null;
    scope_filter: 'alles' | 'food_drinks' | 'custom' | null;
    scope_keywords: string[] | null;
    lead_time_days: number | null;
    /* 1 = kostprijs-leverancier, 2+ = volgorde winkelkeuze, null = doet niet mee. */
    voorkeur_rang: number | null;
    created_at: string;
    /** Wachtende prijswijzigingen; null = nu niet te tellen. */
    pendingMutations?: number | null;
}

const KNOWN_PORTALS = [
    { hint: 'sligro',     naam: 'Sligro',      url: 'https://www.sligro.nl/' },
    { hint: 'makro',      naam: 'Makro',       url: 'https://www.makro.nl/' },
    { hint: 'baktotaal',  naam: 'Baktotaal',   url: 'https://www.baktotaal.nl/' },
    { hint: 'vuurenrook', naam: 'Vuur & Rook', url: 'https://vuurenrook.nl/' },
    { hint: 'hanos',      naam: 'Hanos',       url: 'https://www.hanos.nl/' },
    { hint: 'bidfood',    naam: 'Bidfood',     url: 'https://www.bidfood.nl/' },
];

function fmtRelative(iso: string | null): string {
    if (!iso) return 'nooit';
    const d = new Date(iso);
    const diff = (Date.now() - d.getTime()) / 1000;
    if (diff < 60) return `${Math.floor(diff)}s geleden`;
    if (diff < 3600) return `${Math.floor(diff / 60)} min geleden`;
    if (diff < 86400) return `${Math.floor(diff / 3600)} uur geleden`;
    if (diff < 604800) return `${Math.floor(diff / 86400)} dgn geleden`;
    return d.toLocaleDateString('nl-NL', { day: '2-digit', month: 'short' });
}

export default function LeveranciersPage() {
    const showToast = useToast();
    const bonScan = useBonScan();
    const showConfirm = useConfirm();
    const searchParams = useSearchParams();
    const router = useRouter();
    /* De lijst van de vorige keer staat er meteen; aanpassen kan zodra hij ververst is. */
    const { begin, oud, vers, mislukt } = useBewaard<Leverancier[]>('leverancierslijst');
    const [leveranciers, setLeveranciers] = useState<Leverancier[]>(begin?.waarde ?? []);
    const [loading, setLoading] = useState(begin === null);
    /* Lukte verversen niet, dan blijft de lijst te bekijken; aanpassen kan weer als hij ververst is. */
    const [fout, setFout] = useState<string | null>(null);
    const [wizardOpen, setWizardOpen] = useState(false);
    const [extPanelOpen, setExtPanelOpen] = useState(false);
    const [reviewOpen, setReviewOpen] = useState<{ id: number; naam: string } | null>(null);
    const [nummersOpen, setNummersOpen] = useState<{ id: number; naam: string } | null>(null);
    /* Zoeken en filteren gebeurt in de lijst die al geladen is. */
    const [zoek, setZoek] = useState('');
    const [soort, setSoort] = useState<string>('alle');
    const [toon, setToon] = useState<'alles' | 'nakijken'>('alles');
    /* Na een scan op prijswijzigingen haalt de melding de alerts opnieuw op. */
    const [margeVersie, setMargeVersie] = useState(0);

    const load = useCallback(async () => {
        setLoading(true);
        try {
            const r = await fetch('/api/leveranciers');
            const d = await r.json().catch(() => null);
            if (!r.ok) throw new Error(d?.error || 'kon leveranciers niet laden');
            if (!Array.isArray(d?.data)) throw new Error('kon leveranciers niet laden');
            const lijst = d.data as Leverancier[];
            setLeveranciers(lijst);
            setFout(null);
            vers(lijst, lijst.every(l => l.pendingMutations !== null));
        } catch (e) {
            mislukt();
            setFout((e as Error).message);
        } finally {
            setLoading(false);
        }
    }, [vers, mislukt]);

    useEffect(() => { load(); }, [load]);

    /* Auto-open review-sheet via ?review={leverancierId} URL-param.
       Gebruikt zodra de leverancier-lijst geladen is. */
    useEffect(() => {
        const revIdStr = searchParams.get('review');
        if (!revIdStr || reviewOpen) return;
        const revId = Number(revIdStr);
        if (!Number.isInteger(revId)) return;
        const lev = leveranciers.find(l => l.id === revId);
        if (lev) {
            setReviewOpen({ id: lev.id, naam: lev.naam });
            /* Clear param zodat refresh niet opnieuw opent */
            router.replace('/leveranciers', { scroll: false });
        }
    }, [searchParams, leveranciers, reviewOpen, router]);

    async function archive(id: number, naam: string) {
        showConfirm(`Leverancier "${naam}" archiveren? Producten blijven in voorraad.`, async () => {
            const r = await fetch(`/api/leveranciers/${id}`, { method: 'DELETE' });
            if (!r.ok) {
                const d = await r.json().catch(() => ({}));
                showToast(d?.error || 'archiveren mislukt', 'error');
                return;
            }
            showToast('Gearchiveerd', 'success');
            load();
        });
    }

    /* De scan op prijswijzigingen stond als knopje in de groene balk "Geen open
       marge-alerts". Die balk is weg; de scan zit nu onder de drie puntjes. */
    async function scanMarge() {
        try {
            const r = await fetch('/api/voorraad/marge-alerts', { method: 'POST', credentials: 'include' });
            if (!r.ok) throw new Error();
            setMargeVersie(v => v + 1);
            showToast('Prijzen gecontroleerd', 'success');
        } catch {
            showToast('Controleren mislukt', 'error');
        }
    }

    const soorten = Array.from(new Set(leveranciers.map(l => l.type).filter((t): t is string => !!t))).sort();
    const q = zoek.trim().toLowerCase();
    const gefilterd = leveranciers.filter(l =>
        (soort === 'alle' || l.type === soort) && (!q || (l.naam || '').toLowerCase().includes(q))
        && (toon === 'alles' || (l.pendingMutations ?? 0) > 0),
    );
    const teNakijken = leveranciers.filter(l => (l.pendingMutations ?? 0) > 0);
    const tellingOnbekend = leveranciers.some(l => l.pendingMutations === null);
    const zonderMail = leveranciers.filter(l => !l.email);
    const namen = (lijst: Leverancier[]) => `${lijst.slice(0, 3).map(l => l.naam).join(', ')}${lijst.length > 3 ? ` en nog ${lijst.length - 3}` : ''}`;
    const eersteKeer = (loading || fout !== null) && leveranciers.length === 0;

    return (
        <RequireTier feature="price_intelligence">
            <Werkblad>
                <WerkbladKop
                    titel="Leveranciers"
                    aantal={eersteKeer ? null : gefilterd.length !== leveranciers.length ? `${gefilterd.length} van ${leveranciers.length}` : leveranciers.length}
                    actie={<Button icon={<Plus size={14} />} onClick={() => setWizardOpen(true)}>Leverancier toevoegen</Button>}
                    meer={[
                        { label: 'Bon scannen', icon: <Camera size={15} />, onClick: bonScan.scan },
                        { label: 'Prijslijsten uploaden (pdf)', icon: <FileText size={15} />, href: '/leveranciers/bulk-upload' },
                        { label: 'Extensie verbinden', icon: <Chrome size={15} />, onClick: () => setExtPanelOpen(true) },
                        { label: 'Controleer op prijswijzigingen', icon: <RefreshCw size={15} />, onClick: scanMarge },
                    ]}
                    uitleg={{
                        intro: 'Waar je producten en prijzen vandaan komen.',
                        punten: [
                            { lead: 'Voorkeur 1', text: 'is de groothandel waarop de kostprijs van je recepten rekent. 2 en verder is de volgorde waarin je in de bestellijst kiest waar je heen gaat.' },
                            { lead: 'Levertijd', text: 'in dagen bepaalt hoe vroeg de bestellijst waarschuwt. Leeg is 8 dagen.' },
                            { lead: 'Nakijken', text: 'staat bij een leverancier als een scan nieuwe producten of prijzen heeft gevonden.' },
                        ],
                    }}
                />

                {fout !== null && (
                    <Melding icoon={<AlertTriangle size={15} />} actie={<Button size="sm" loading={loading} disabled={loading} onClick={load}>Opnieuw proberen</Button>}>
                        De leveranciers konden niet geladen worden.{leveranciers.length > 0 ? ' Je ziet de lijst van de vorige keer.' : ''}{oud ? ' Aanpassen kan weer als het laden lukt.' : ''}
                    </Melding>
                )}
                {tellingOnbekend && <Melding icoon={<AlertTriangle size={15} />} actie={<Button size="sm" loading={loading} disabled={loading} onClick={load}>Opnieuw proberen</Button>}>Hoeveel nieuwe prijzen er wachten is nu onbekend. De rest van de lijst klopt.</Melding>}

                <MargeAlertBanner versie={margeVersie} />

                {leveranciers.length > 0 && (
                    <Tafel taken={[
                        teNakijken.length > 0 && {
                            titel: `Bij ${teNakijken.length} ${teNakijken.length === 1 ? 'leverancier' : 'leveranciers'} zijn nieuwe prijzen gevonden`,
                            sub: `Nakijken bij ${namen(teNakijken)}`,
                            onClick: () => setToon(toon === 'nakijken' ? 'alles' : 'nakijken'), aan: toon === 'nakijken',
                        },
                        zonderMail.length > 0 && {
                            titel: `${zonderMail.length} ${zonderMail.length === 1 ? 'leverancier heeft' : 'leveranciers hebben'} geen e-mailadres`,
                            sub: 'Vul het in bij Bestellen. Daar zoekt het kantoor ook in je mail.',
                            href: '/kantoor/ruimte/bestellen',
                        },
                    ]} />
                )}
                {leveranciers.length > 0 && (
                    <Werkbalk zoek={zoek} onZoek={setZoek} zoekTekst="Zoek leverancier">
                        {soorten.length > 1 && (
                            <FilterChips
                                label="Soort leverancier"
                                actief={soort}
                                onKies={setSoort}
                                opties={[
                                    { id: 'alle', label: 'Alle', aantal: leveranciers.length },
                                    ...soorten.map(t => ({ id: t, label: t, aantal: leveranciers.filter(l => l.type === t).length })),
                                ]}
                            />
                        )}
                    </Werkbalk>
                )}

                
                <div>
                    <Lijst>
                        {eersteKeer && <Leeg titel={fout !== null && !loading ? 'Leveranciers onbekend' : 'Leveranciers laden'} />}
                        {!eersteKeer && leveranciers.length === 0 && (
                            <Leeg
                                icoon={<Store size={20} />}
                                titel="Nog geen leveranciers"
                                tekst="Voeg je eerste leverancier toe: Sligro, Makro, Baktotaal, Vuur & Rook of een lokale slager."
                                actie={<Button icon={<Plus size={14} />} onClick={() => setWizardOpen(true)}>Leverancier toevoegen</Button>}
                            />
                        )}
                        {leveranciers.length > 0 && gefilterd.length === 0 && (
                            <Leeg icoon={<Search size={20} />} titel="Geen leveranciers gevonden" tekst="Pas je zoekwoord of het filter aan." />
                        )}
                        <div className="contents" inert={oud && fout === null}>{gefilterd.map(lev => (
                            <LeverancierCard
                                key={`${lev.id}-${oud}`}
                                lev={lev}
                                alleenKijken={oud}
                                onArchive={() => archive(lev.id, lev.naam)}
                                onRefresh={load}
                                onReview={() => setReviewOpen({ id: lev.id, naam: lev.naam })}
                                onNummers={() => setNummersOpen({ id: lev.id, naam: lev.naam })}
                            />
                        ))}</div>
                    </Lijst>
                </div>

                {wizardOpen && (
                    <AddWizard
                        onClose={() => setWizardOpen(false)}
                        onCreated={() => { setWizardOpen(false); load(); }}
                    />
                )}
                {extPanelOpen && (
                    <ExtensionConnectPanel onClose={() => setExtPanelOpen(false)} />
                )}
                {nummersOpen && (
                    <NummersLade
                        leverancierId={nummersOpen.id}
                        naam={nummersOpen.naam}
                        onClose={() => setNummersOpen(null)}
                        onBewaard={() => { showToast(`Nummers van ${nummersOpen.naam} bewaard`, 'success'); setNummersOpen(null); }}
                    />
                )}
                {reviewOpen && (
                    <LeverancierReviewSheet
                        leverancierId={reviewOpen.id}
                        leverancierNaam={reviewOpen.naam}
                        onClose={() => { setReviewOpen(null); load(); }}
                    />
                )}
            </Werkblad>
        </RequireTier>
    );
}

/* ════════════════ LIST ════════════════ */

function safeHostname(url: string | null | undefined): string | null {
    if (!url) return null;
    try {
        const h = new URL(url).hostname;
        return h || null;
    } catch {
        return null;
    }
}

function LeverancierCard({ lev, alleenKijken, onArchive, onRefresh, onReview, onNummers }: { lev: Leverancier; /** De lijst is nog van de vorige keer. */ alleenKijken: boolean; onArchive: () => void; onRefresh: () => void; onReview: () => void; onNummers: () => void }) {
    const showToast = useToast();
    const router = useRouter();
    /* Levertijd (fix #3): stuurt de 'bestel vóór'-datum per leverancier op /inkoop.
       Bewaart op blur; leeg = wissen (dan valt /inkoop terug op 8 dagen). */
    const [leadEdit, setLeadEdit] = useState<string>(lev.lead_time_days != null ? String(lev.lead_time_days) : '');
    async function saveLeadTime() {
        const raw = leadEdit.trim();
        const val = raw === '' ? null : Math.max(0, Math.min(365, Math.round(Number(raw))));
        if (raw !== '' && !Number.isFinite(val as number)) { setLeadEdit(lev.lead_time_days != null ? String(lev.lead_time_days) : ''); return; }
        if ((val ?? null) === (lev.lead_time_days ?? null)) return;  // niets gewijzigd
        try {
            const r = await fetch(`/api/leveranciers/${lev.id}`, {
                method: 'PATCH', headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ lead_time_days: val }),
            });
            if (!r.ok) throw new Error();
            showToast(`Levertijd ${lev.naam}: ${val == null ? 'gewist' : val + (val === 1 ? ' dag' : ' dagen')}`, 'success');
            onRefresh();
        } catch {
            showToast('Levertijd opslaan mislukt', 'error');
        }
    }
    /* Leveranciersvoorkeur (golf 1): rang 1 rekent de kostprijs van elk recept,
       rang 2+ is de volgorde voor "vandaag naar de …" in de bestellijst. */
    async function saveRang(raw: string) {
        const val = raw === '' ? null : Number(raw);
        if ((val ?? null) === (lev.voorkeur_rang ?? null)) return;
        try {
            const r = await fetch(`/api/leveranciers/${lev.id}`, {
                method: 'PATCH', headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ voorkeur_rang: val }),
            });
            const body = await r.json().catch(() => ({}));
            if (!r.ok) throw new Error(body.error || 'Opslaan mislukt');
            showToast(val === 1
                ? `${lev.naam} rekent voortaan de kostprijs van je recepten`
                : val == null ? `${lev.naam} doet niet meer mee in de voorkeur` : `${lev.naam} is keus ${val} in de bestellijst`, 'success');
            onRefresh();
        } catch (e) {
            showToast((e as Error).message, 'error');
        }
    }
    const isRunning = lev.last_sync_status === 'running';
    const isFailed = lev.last_sync_status === 'failed';
    const hasPending = (lev.pendingMutations ?? 0) > 0;
    const methodLabel =
        lev.import_method === 'extension' ? 'Extensie scan' :
        lev.import_method === 'email_in' ? 'Email-in' :
        lev.import_method === 'csv' ? 'CSV upload' :
        lev.import_method === 'manual' ? 'Handmatig' : 'Niet ingesteld';
    const portalHost = safeHostname(lev.portal_url);
    const prijslijsten = `/leveranciers/${lev.id}/prijslijsten`;

    const sub = [
        lev.products_count == null ? null : `${lev.products_count} producten`,
        `laatste sync ${fmtRelative(lev.last_sync_at)}`,
        methodLabel,
        lev.scope_filter === 'food_drinks' ? 'alleen food en drinks' : lev.scope_filter === 'custom' ? 'eigen selectie' : null,
    ].filter(Boolean).join(' · ');

    const meer: MeerItem[] = [
        { label: 'KvK, btw en IBAN', icon: <Fingerprint size={15} />, onClick: onNummers },
        { label: 'Prijslijsten (pdf)', icon: <FileText size={15} />, href: prijslijsten },
        { label: 'Winkelproducten', icon: <Store size={15} />, href: `/leveranciers/${lev.id}/winkel` },
        { label: 'Historie', icon: <History size={15} />, href: `/leveranciers/historie/${lev.id}` },
        ...(lev.portal_url ? [{ label: 'Open portal', icon: <ExternalLink size={15} />, onClick: () => { if (lev.portal_url) window.open(lev.portal_url, '_blank', 'noopener,noreferrer'); } }] : []),
        { label: 'Status verversen', icon: <RefreshCw size={15} />, onClick: onRefresh },
        ...(alleenKijken ? [] : [{ label: 'Archiveren', icon: <Trash2 size={15} />, onClick: onArchive, gevaarlijk: true }]),
    ];

    return (
        <Rij
            /* Klik op de rij opent de prijslijsten, net als voorheen de linkerkant van de kaart. */
            onClick={() => router.push(prijslijsten)}
            pijl={false}
            voor={portalHost ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                    src={`https://www.google.com/s2/favicons?domain=${portalHost}&sz=64`}
                    width={24} height={24}
                    style={{ borderRadius: 4 }}
                    onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }}
                    alt=""
                />
            ) : <Store size={18} />}
            titel={<>
                {lev.naam}
                {(lev.type || isRunning || isFailed) && (
                    <span style={{ marginLeft: 8, display: 'inline-flex', gap: 6, verticalAlign: 'middle' }}>
                        {lev.type && <Label>{lev.type}</Label>}
                        {isRunning && <Label toon="info">Sync bezig</Label>}
                        {isFailed && <Label toon="fout">Sync mislukt</Label>}
                    </span>
                )}
            </>}
            sub={sub}
            midden={
                <span onClick={(e) => e.stopPropagation()} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    {/* Voorkeur-rang: 1 = rekent de kostprijs, 2+ = winkelkeuze in de bestellijst */}
                    <select
                        disabled={alleenKijken}
                        value={lev.voorkeur_rang ?? ''}
                        onChange={(e) => saveRang(e.target.value)}
                        aria-label={`Voorkeur ${lev.naam}`}
                        title="1 = de groothandel waarop de kostprijs van je recepten rekent. 2 en verder = de volgorde waarin je in de bestellijst kunt kiezen waar je heen gaat. Leeg = doet niet mee."
                        style={{
                            height: 34, maxWidth: 150, padding: '0 8px', borderRadius: 8, fontSize: 12,
                            border: lev.voorkeur_rang === 1 ? '1px solid var(--brand)' : '1px solid var(--border)',
                            background: lev.voorkeur_rang === 1 ? 'color-mix(in srgb, var(--brand) 10%, transparent)' : 'transparent',
                            color: lev.voorkeur_rang === 1 ? 'var(--brand)' : 'var(--muted)', cursor: 'pointer',
                        }}
                    >
                        <option value="">Geen voorkeur</option>
                        <option value="1">1 · rekent kostprijs</option>
                        <option value="2">2 · tweede keus</option>
                        <option value="3">3</option>
                        <option value="4">4</option>
                    </select>
                    {/* Levertijd in dagen — stuurt de 'bestel vóór'-deadline op /inkoop (fix #3) */}
                    <span
                        title="Levertijd in dagen — bepaalt hoe vroeg 'bestel vóór' op /inkoop waarschuwt. Leeg = standaard 8 dagen."
                        style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '0 8px', height: 34, borderRadius: 8, border: '1px solid var(--border)', color: 'var(--muted)' }}
                    >
                        <Clock size={12} />
                        <input
                            type="number" min={0} max={365}
                            disabled={alleenKijken}
                            value={leadEdit}
                            onChange={(e) => setLeadEdit(e.target.value)}
                            onBlur={saveLeadTime}
                            onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
                            placeholder="8"
                            aria-label={`Levertijd ${lev.naam} in dagen`}
                            style={{ width: 30, background: 'transparent', border: 'none', color: 'var(--text)', fontSize: 12, textAlign: 'right', outline: 'none', MozAppearance: 'textfield' }}
                        />
                        <span style={{ fontSize: 11 }}>d</span>
                    </span>
                </span>
            }
            rechts={<>
                {hasPending && (
                    <span onClick={(e) => e.stopPropagation()}>
                        <Button size="sm" icon={<Sparkles size={13} />} onClick={onReview}>Nakijken {lev.pendingMutations}</Button>
                    </span>
                )}
                <span onClick={(e) => e.stopPropagation()} style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                    <Link href={`/leveranciers/${lev.id}/producten`} className="btn btn-ghost btn-sm" title="Gesynchroniseerde producten en prijzen per eenheid">
                        <Package size={13} /> Producten
                    </Link>
                    <MeerMenu items={meer} label={`Meer acties voor ${lev.naam}`} />
                </span>
            </>}
        />
    );
}

/* ════════════════ ADD WIZARD ════════════════ */

interface DetectedInfo {
    naam: string;
    portal_hint: string | null;
    portal_url: string;
    scope_filter: 'alles' | 'food_drinks';
    import_method_suggestion: 'extension' | 'email_in' | 'csv' | 'manual';
    favicon_url: string | null;
    known: boolean;
    notes: string | null;
}

function AddWizard({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
    const showToast = useToast();
    const router = useRouter();
    const [url, setUrl] = useState('');
    const [detecting, setDetecting] = useState(false);
    const [detected, setDetected] = useState<DetectedInfo | null>(null);
    const [naam, setNaam] = useState('');
    const [scopeFilter, setScopeFilter] = useState<'alles' | 'food_drinks' | 'custom'>('food_drinks');
    const [scopeKeywords, setScopeKeywords] = useState('');
    const [portalHint, setPortalHint] = useState<string | null>(null);
    const [portalUrl, setPortalUrl] = useState<string | null>(null);
    const [submitting, setSubmitting] = useState(false);

    async function detect(targetUrl: string) {
        const trimmed = targetUrl.trim();
        if (!trimmed) return;
        setDetecting(true);
        setDetected(null);
        try {
            const r = await fetch('/api/leveranciers/detect', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ url: trimmed }),
            });
            const d = await r.json();
            if (!r.ok) throw new Error(d?.error || 'Detectie mislukt');
            setDetected(d);
            setNaam(d.naam || '');
            setScopeFilter(d.scope_filter || 'food_drinks');
            setPortalHint(d.portal_hint || null);
            setPortalUrl(d.portal_url || trimmed);
        } catch (e) {
            showToast((e as Error).message, 'error');
        } finally {
            setDetecting(false);
        }
    }

    function pickKnownPortal(p: typeof KNOWN_PORTALS[number]) {
        const targetUrl = p.url;
        setUrl(targetUrl);
        detect(targetUrl);
    }

    async function createLeverancier(
        method: 'extension' | 'email_in' | 'csv' | 'manual',
        opts?: { afterCreate?: 'bulk-upload' | 'prijslijsten' },
    ) {
        if (naam.trim().length < 2) {
            showToast('Naam minimaal 2 karakters', 'error');
            return;
        }
        setSubmitting(true);
        try {
            const keywords = scopeFilter === 'custom'
                ? scopeKeywords.split(',').map(s => s.trim()).filter(s => s.length > 0).slice(0, 30)
                : null;
            const r = await fetch('/api/leveranciers', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({
                    naam: naam.trim(),
                    import_method: method,
                    portal_hint: portalHint,
                    portal_url: portalUrl || null,
                    scope_filter: scopeFilter,
                    scope_keywords: keywords,
                }),
            });
            const d = await r.json();
            if (!r.ok) throw new Error(d?.error || 'Aanmaken mislukt');
            showToast(`${naam} toegevoegd${d.restored ? ' (hersteld)' : ''}`, 'success');

            const newId = d?.leverancier?.id ?? d?.id;
            if (opts?.afterCreate === 'bulk-upload') {
                router.push('/leveranciers/bulk-upload');
                onCreated();
                return;
            }
            if (opts?.afterCreate === 'prijslijsten' && typeof newId === 'number') {
                router.push(`/leveranciers/${newId}/prijslijsten`);
                onCreated();
                return;
            }
            onCreated();
        } catch (e) {
            showToast((e as Error).message, 'error');
        } finally {
            setSubmitting(false);
        }
    }

    const canDetect = url.trim().length > 4 && !detecting;
    const hasResult = !!detected;
    const suggestedMethod = detected?.import_method_suggestion || 'extension';

    return (
        <div onClick={onClose} style={{
            position: 'fixed', inset: 0, background: 'rgba(0,0,0,.65)', zIndex: 100,
            display: 'flex', justifyContent: 'center', alignItems: 'center', padding: 16,
            backdropFilter: 'blur(4px)',
        }}>
            <div onClick={e => e.stopPropagation()} style={{
                width: '100%', maxWidth: 640, maxHeight: '90vh', overflow: 'auto',
                background: 'var(--bg)', border: `1px solid ${GOLD}44`, borderRadius: 14,
            }}>
                {/* Header */}
                <div style={{
                    padding: '18px 22px', borderBottom: '1px solid var(--border)',
                    display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                }}>
                    <div>
                        <div style={{ fontSize: 16, fontWeight: 700 }}>Leverancier toevoegen</div>
                        <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 2 }}>
                            Plak de website-URL — AI detecteert de rest
                        </div>
                    </div>
                    <button onClick={onClose} style={{
                        width: 32, height: 32, borderRadius: 8, background: 'transparent',
                        border: '1px solid var(--border)', cursor: 'pointer', color: 'var(--muted)',
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                    }}>
                        <X size={14} />
                    </button>
                </div>

                <div style={{ padding: 22, display: 'flex', flexDirection: 'column', gap: 18 }}>

                    {/* URL input + detect button */}
                    <div>
                        <label style={{ display: 'block', fontSize: 11, letterSpacing: '.1em', textTransform: 'uppercase', color: 'var(--muted)', fontWeight: 700, marginBottom: 6 }}>
                            Website-URL van de leverancier
                        </label>
                        <div style={{ display: 'flex', gap: 8 }}>
                            <input
                                autoFocus
                                value={url}
                                onChange={e => { setUrl(e.target.value); setDetected(null); }}
                                onKeyDown={e => { if (e.key === 'Enter' && canDetect) detect(url); }}
                                placeholder="https://www.makro.nl"
                                style={{
                                    flex: 1, padding: '11px 14px', borderRadius: 10,
                                    background: 'var(--card)', border: '1px solid var(--border)',
                                    color: 'var(--text)', fontSize: 14,
                                }}
                            />
                            <button
                                onClick={() => detect(url)}
                                disabled={!canDetect}
                                style={{
                                    display: 'inline-flex', alignItems: 'center', gap: 6,
                                    padding: '11px 16px', borderRadius: 10, flexShrink: 0,
                                    background: canDetect ? GOLD : 'var(--card)',
                                    color: canDetect ? '#0c0b09' : 'var(--muted)',
                                    border: `1px solid ${canDetect ? GOLD : 'var(--border)'}`,
                                    cursor: canDetect ? 'pointer' : 'not-allowed',
                                    fontWeight: 700, fontSize: 13, transition: 'all .15s',
                                }}
                            >
                                {detecting
                                    ? <><Loader2 size={14} className="animate-spin" /> Detecteren…</>
                                    : <><Sparkles size={14} /> AI detecteert</>
                                }
                            </button>
                        </div>
                    </div>

                    {/* Bekende portalen quickpick */}
                    <div>
                        <div style={{ fontSize: 11, letterSpacing: '.1em', textTransform: 'uppercase', color: 'var(--muted)', fontWeight: 700, marginBottom: 8 }}>
                            Snelkeuze bekende portalen
                        </div>
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(130px, 1fr))', gap: 7 }}>
                            {KNOWN_PORTALS.map(p => {
                                const isActive = detected?.portal_hint === p.hint;
                                return (
                                    <button
                                        key={p.hint}
                                        onClick={() => pickKnownPortal(p)}
                                        disabled={detecting}
                                        style={{
                                            padding: '9px 11px', borderRadius: 10,
                                            background: isActive ? `${GOLD}1A` : 'var(--card)',
                                            border: `1px solid ${isActive ? `${GOLD}66` : 'var(--border)'}`,
                                            cursor: detecting ? 'wait' : 'pointer', textAlign: 'left',
                                            display: 'flex', alignItems: 'center', gap: 8,
                                            transition: 'all .12s',
                                        }}
                                    >
                                        <img
                                            src={`https://www.google.com/s2/favicons?domain=${new URL(p.url).hostname}&sz=32`}
                                            width={16} height={16} style={{ borderRadius: 3 }} alt=""
                                        />
                                        <span style={{ fontSize: 13, fontWeight: 600, color: isActive ? GOLD : 'var(--text)' }}>{p.naam}</span>
                                    </button>
                                );
                            })}
                        </div>
                    </div>

                    {/* Detectie-resultaat */}
                    {hasResult && (
                        <div style={{
                            background: `${GOLD}08`, border: `1px solid ${GOLD}33`,
                            borderRadius: 12, padding: 16, display: 'flex', flexDirection: 'column', gap: 14,
                        }}>
                            {/* Naam + favicon */}
                            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                                {detected!.favicon_url && (
                                    <img src={detected!.favicon_url} width={36} height={36}
                                        style={{ borderRadius: 8, border: '1px solid var(--border)', flexShrink: 0 }}
                                        onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }}
                                        alt=""
                                    />
                                )}
                                <div style={{ flex: 1, minWidth: 0 }}>
                                    <input
                                        value={naam}
                                        onChange={e => setNaam(e.target.value)}
                                        style={{
                                            width: '100%', padding: '8px 12px', borderRadius: 8,
                                            background: 'var(--card)', border: '1px solid var(--border)',
                                            color: 'var(--text)', fontSize: 15, fontWeight: 700,
                                        }}
                                        placeholder="Naam leverancier"
                                    />
                                </div>
                                {detected!.known && (
                                    <span style={{
                                        padding: '4px 9px', borderRadius: 6, flexShrink: 0,
                                        background: `${GOLD}26`, color: GOLD,
                                        fontSize: 10, fontWeight: 700, letterSpacing: '.08em',
                                    }}>
                                        SNEL PAD
                                    </span>
                                )}
                            </div>

                            {detected!.notes && (
                                <div style={{ fontSize: 12, color: 'var(--muted)', display: 'flex', alignItems: 'center', gap: 6 }}>
                                    <AlertTriangle size={12} /> {detected!.notes}
                                </div>
                            )}

                            {/* Scope */}
                            <div>
                                <div style={{ fontSize: 11, letterSpacing: '.08em', textTransform: 'uppercase', color: 'var(--muted)', fontWeight: 700, marginBottom: 8 }}>
                                    Wat halen we op?
                                </div>
                                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                                    <ScopeOption
                                        value="food_drinks" active={scopeFilter === 'food_drinks'}
                                        onClick={() => setScopeFilter('food_drinks')}
                                        title="Alleen food & drinks"
                                        hint="Skip schoonmaak/kantoor/gadgets — aanbevolen voor Sligro, Makro"
                                    />
                                    <ScopeOption
                                        value="alles" active={scopeFilter === 'alles'}
                                        onClick={() => setScopeFilter('alles')}
                                        title="Alles"
                                        hint="Élk product op de site — voor BBQ-shops als Vuur & Rook"
                                    />
                                    <ScopeOption
                                        value="custom" active={scopeFilter === 'custom'}
                                        onClick={() => setScopeFilter('custom')}
                                        title="Custom keywords"
                                        hint="Alleen producten waarvan naam matched met jouw lijst"
                                    />
                                    {scopeFilter === 'custom' && (
                                        <input
                                            value={scopeKeywords}
                                            onChange={e => setScopeKeywords(e.target.value)}
                                            placeholder="vlees, vis, zuivel, kaas, brood, saus, kruiden, …"
                                            style={{
                                                marginTop: 6, padding: '8px 10px', borderRadius: 8,
                                                background: 'var(--bg)', border: '1px solid var(--border)',
                                                color: 'var(--text)', fontSize: 12, width: '100%',
                                            }}
                                        />
                                    )}
                                </div>
                            </div>

                            {/* Import-methode keuze */}
                            <div>
                                <div style={{ fontSize: 11, letterSpacing: '.08em', textTransform: 'uppercase', color: 'var(--muted)', fontWeight: 700, marginBottom: 8 }}>
                                    Hoe halen we de catalogus binnen?
                                </div>
                                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                                    <MethodCard
                                        icon={Globe}
                                        title="Lees uit online portaal"
                                        tagline={detected!.known ? 'Snel pad — wij kennen dit portaal' : 'Werkt voor élk portaal waar je inlogt'}
                                        hint="Vereist Chrome-extensie (eenmalig installeren). Jij logt in zoals altijd → 1 klik scan."
                                        accent={suggestedMethod === 'extension'}
                                        onClick={() => createLeverancier('extension')}
                                        disabled={submitting}
                                    />
                                    <MethodCard
                                        icon={Mail}
                                        title="Stuur prijslijst-mails hierheen"
                                        tagline="Voor leveranciers die mailen"
                                        hint="Forward naar pl-{org}@in.bbqarchitect.app of zet een filter."
                                        accent={suggestedMethod === 'email_in'}
                                        onClick={() => createLeverancier('email_in')}
                                        disabled={submitting}
                                    />
                                    <MethodCard
                                        icon={FileText}
                                        title="Upload prijslijst-PDFs"
                                        tagline="Tot 25 PDFs tegelijk — AI extract"
                                        hint="Vlees-cut herkenning (spiering, kippendij, brisket). 1e binnen 30s, rest in batch."
                                        onClick={() => createLeverancier('manual', { afterCreate: 'bulk-upload' })}
                                        disabled={submitting}
                                    />
                                    <MethodCard
                                        icon={Upload}
                                        title="Ik heb een CSV / Excel"
                                        tagline="Eenmalige import"
                                        hint="Drag-drop in /price-intelligence → tab Pricelists."
                                        onClick={() => createLeverancier('csv')}
                                        disabled={submitting}
                                    />
                                    <MethodCard
                                        icon={PenTool}
                                        title="Begin leeg, vul handmatig"
                                        tagline="Voor lokale leveranciers met weinig items"
                                        hint="Lege start — typ producten in voorraad."
                                        onClick={() => createLeverancier('manual')}
                                        disabled={submitting}
                                    />
                                </div>
                            </div>

                            {submitting && (
                                <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: GOLD, fontSize: 13 }}>
                                    <Loader2 size={14} className="animate-spin" /> Bezig…
                                </div>
                            )}
                        </div>
                    )}

                    {!hasResult && !detecting && (
                        <div style={{ textAlign: 'center', color: 'var(--muted)', fontSize: 13, padding: '8px 0' }}>
                            Plak een URL of kies een portaal hierboven — AI detecteert naam, scope en de beste import-methode.
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}

function ScopeOption({ value, active, onClick, title, hint }: {
    value: string; active: boolean; onClick: () => void; title: string; hint: string;
}) {
    return (
        <button
            onClick={onClick}
            style={{
                display: 'flex', alignItems: 'flex-start', gap: 10,
                padding: '8px 10px', borderRadius: 8,
                background: active ? `${GOLD}10` : 'transparent',
                border: `1px solid ${active ? `${GOLD}55` : 'var(--border)'}`,
                cursor: 'pointer', textAlign: 'left',
            }}
        >
            <span style={{
                width: 14, height: 14, flexShrink: 0, borderRadius: 99, marginTop: 1,
                border: `2px solid ${active ? GOLD : 'var(--muted)'}`,
                background: active ? GOLD : 'transparent',
                boxShadow: active ? 'inset 0 0 0 2px var(--bg)' : 'none',
            }} />
            <div style={{ flex: 1 }}>
                <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)' }}>{title}</div>
                <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 1 }}>{hint}</div>
            </div>
        </button>
    );
}

function MethodCard({ icon: Icon, title, tagline, hint, accent, onClick, disabled }: {
    icon: any; title: string; tagline: string; hint: string; accent?: boolean;
    onClick: () => void; disabled?: boolean;
}) {
    return (
        <button onClick={onClick} disabled={disabled} style={{
            background: accent ? `${GOLD}10` : 'var(--card)',
            border: `1px solid ${accent ? `${GOLD}66` : 'var(--border)'}`,
            borderRadius: 12, padding: 14, textAlign: 'left',
            display: 'flex', alignItems: 'flex-start', gap: 12,
            cursor: disabled ? 'wait' : 'pointer', opacity: disabled ? 0.5 : 1,
            transition: 'all .15s',
        }}>
            <div style={{
                width: 38, height: 38, borderRadius: 10, flexShrink: 0,
                background: accent ? `${GOLD}26` : 'rgba(130,130,130,.12)',
                border: `1px solid ${accent ? `${GOLD}66` : 'var(--border)'}`,
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                color: accent ? GOLD : 'var(--muted)',
            }}>
                <Icon size={17} />
            </div>
            <div style={{ flex: 1 }}>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 14, fontWeight: 700, color: 'var(--text)' }}>{title}</span>
                    {accent && <span style={{ fontSize: 9, padding: '2px 6px', borderRadius: 4, background: `${GOLD}26`, color: GOLD, fontWeight: 700, letterSpacing: '.1em' }}>AANBEVOLEN</span>}
                </div>
                <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 2 }}>{tagline}</div>
                <div style={{ fontSize: 11, color: 'var(--muted-light)', marginTop: 6, lineHeight: 1.5 }}>{hint}</div>
            </div>
            <ChevronRight size={16} style={{ color: 'var(--muted)', flexShrink: 0, marginTop: 12 }} />
        </button>
    );
}

function primaryBtn(disabled?: boolean): React.CSSProperties {
    return {
        display: 'inline-flex', alignItems: 'center', gap: 6,
        padding: '10px 14px', borderRadius: 10,
        background: GOLD, color: '#0c0b09', border: 'none',
        cursor: disabled ? 'not-allowed' : 'pointer', opacity: disabled ? 0.5 : 1,
        fontWeight: 700, fontSize: 13,
    };
}
function ghostBtn(): React.CSSProperties {
    return {
        padding: '10px 14px', borderRadius: 10,
        background: 'transparent', color: 'var(--text)', border: '1px solid var(--border)',
        cursor: 'pointer', fontWeight: 600, fontSize: 13,
    };
}

