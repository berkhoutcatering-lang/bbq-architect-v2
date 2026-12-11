/* eslint-disable @typescript-eslint/no-explicit-any */
'use client';
import React, { useState, useEffect, useRef } from 'react';
import { Sparkles, X, Loader2, AlertTriangle, Check, ArrowRight, Users, Calendar, Euro, Minus, Plus, BookOpen } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useOrg } from '@/lib/OrgContext';
import CarbonScoreCard from '@/components/CarbonScoreCard';
import AiBadge from '@/components/ai/AiBadge';
import { track } from '@/lib/track';

import { formatEur, formatPercent } from '@/lib/format';

/* localStorage key voor draft-autosave. TTL: 7 dagen — daarna stale draft
   weggooien zodat een vergeten concept niet eeuwig blijft hangen. */
const DRAFT_KEY = 'bbq_ai_offerte_wizard_draft';
const DRAFT_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const GOLD = '#c4a35a';

type Props = {
    open: boolean;
    onClose: () => void;
    onSaved: (offerteId: number) => void;
};

export default function AiOfferteWizard({ open, onClose, onSaved }: Props) {
    const { orgId } = useOrg();
    const [step, setStep] = useState<'input' | 'generating' | 'preview'>('input');
    const [clientName, setClientName] = useState('');
    const [clientAddress, setClientAddress] = useState('');
    const [eventDate, setEventDate] = useState('');
    const [gasten, setGasten] = useState(20);
    const [vegaCount, setVegaCount] = useState(0);
    const [gangen, setGangen] = useState('3');
    const [prompt, setPrompt] = useState('');
    const [existingKlanten, setExistingKlanten] = useState<any[]>([]);
    const [existingGerechten, setExistingGerechten] = useState<any[]>([]);
    const [generated, setGenerated] = useState<any | null>(null);
    const [prijsPp, setPrijsPp] = useState<number | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);

    // Sync prijsPp met AI-suggestie zodra generated binnenkomt; reset bij weg-gaan
    useEffect(() => {
        if (generated) {
            const suggestion = generated.adviesprijs_pp || Math.ceil((generated.totale_kostprijs_pp || 35) * 2);
            setPrijsPp(Number(suggestion));
        } else {
            setPrijsPp(null);
        }
    }, [generated]);

    // Preload klanten + gerechten
    useEffect(() => {
        if (!open || !supabase) return;
        Promise.all([
            supabase.from('klanten').select('naam,bedrijf,adres,type').limit(50),
            /* Inspiratie Bibliotheek v5: alleen ⭐-aangevinkte gerechten in de wizard.
               PR1-backfill heeft alle status='actief' gerechten op true gezet, dus
               geen disruptie. Defensive: `!== false` zodat oude omgevingen (zonder
               is_in_wizard-kolom) niet plots leeg lopen. */
            supabase.from('gerechten').select('naam,gang_slug,tags,kostprijs_pp,is_in_wizard').limit(200),
        ]).then(([kl, ge]) => {
            setExistingKlanten(kl.data || []);
            const wizardGerechten = (ge.data || []).filter(
                (g: Record<string, unknown>) => g.is_in_wizard !== false,
            );
            setExistingGerechten(wizardGerechten);
        });
    }, [open]);

    /* Reset of restore bij open. Als er een verse draft (< 7 dagen) in
       localStorage staat herstellen we het concept zonder pop-up — de
       gebruiker ziet zijn eigen invoer terug en kan gewoon doorwerken. */
    useEffect(() => {
        if (!open) return;
        setStep('input');
        setGenerated(null);
        setError(null);

        try {
            const saved = localStorage.getItem(DRAFT_KEY);
            if (saved) {
                const d = JSON.parse(saved) as Record<string, unknown>;
                const age = Date.now() - (Number(d.savedAt) || 0);
                if (age < DRAFT_TTL_MS) {
                    if (typeof d.clientName === 'string') setClientName(d.clientName);
                    if (typeof d.clientAddress === 'string') setClientAddress(d.clientAddress);
                    if (typeof d.eventDate === 'string' && d.eventDate) setEventDate(d.eventDate);
                    if (typeof d.gasten === 'number') setGasten(d.gasten);
                    if (typeof d.vegaCount === 'number') setVegaCount(d.vegaCount);
                    if (typeof d.gangen === 'string') setGangen(d.gangen);
                    if (typeof d.prompt === 'string') setPrompt(d.prompt);
                    /* Lead-handoff: kwam er een vers AI-concept mee uit de
                       leads-drawer? Direct naar het controle-scherm — geen
                       tweede generatie van ~2 minuten (fix 2026-06-12). */
                    const gen = d.generated as { gerechten?: unknown[] } | undefined;
                    if (gen && Array.isArray(gen.gerechten) && gen.gerechten.length > 0) {
                        setGenerated(gen);
                        setStep('preview');
                    }
                    return;
                }
                /* Stale draft (> TTL) → verwijderen. */
                localStorage.removeItem(DRAFT_KEY);
            }
        } catch { /* localStorage onbereikbaar (private mode, full disk) — negeren. */ }

        /* Geen (geldige) draft — default event datum: 4 weken vooruit. */
        const def = new Date();
        def.setDate(def.getDate() + 28);
        setEventDate(def.toISOString().slice(0, 10));
    }, [open]);

    /* Autosave (debounced) — alleen in input-step, anders zou een vers
       gegenereerd menu meteen overschreven worden door een lege save. */
    const draftTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    useEffect(() => {
        if (!open || step !== 'input') return;
        if (draftTimerRef.current) clearTimeout(draftTimerRef.current);
        draftTimerRef.current = setTimeout(() => {
            try {
                localStorage.setItem(DRAFT_KEY, JSON.stringify({
                    clientName, clientAddress, eventDate, gasten, vegaCount, gangen, prompt,
                    savedAt: Date.now(),
                }));
            } catch { /* ignore */ }
        }, 500);
        return () => { if (draftTimerRef.current) clearTimeout(draftTimerRef.current); };
    }, [open, step, clientName, clientAddress, eventDate, gasten, vegaCount, gangen, prompt]);

    async function generate() {
        if (!clientName.trim()) { setError('Vul een klantnaam in'); return; }
        setStep('generating');
        setError(null);
        try {
            const existing = existingGerechten.map(g => ({ naam: g.naam, gang: g.gang_slug, tags: g.tags }));
            const fullPrompt = `${prompt.trim() || 'BBQ-menu'} — ${gasten} gasten${vegaCount > 0 ? ` (${vegaCount} vega)` : ''}, event op ${eventDate}`;
            const res = await fetch('/api/recipe-generate', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    mode: 'menu',
                    prompt: fullPrompt,
                    existing,
                    options: { gasten, gangen },
                }),
            });
            const body = await res.json();
            if (!res.ok) {
                setError(body.error || 'AI fout');
                setStep('input');
                return;
            }
            setGenerated(body.data);
            setStep('preview');
            /* Activation tracking — `ai_wizard_used` markeert dat een tenant
               de AI-wizard tot een succesvol resultaat heeft gebracht. ux-master
               sectie 3 KPI 5: AI-adoptie-rate ≥30%. */
            track('ai_wizard_used', { wizard: 'offerte', gasten, datum: eventDate });
        } catch (e: any) {
            setError(e.message || 'Onbekende fout');
            setStep('input');
        }
    }

    async function saveAsOfferte() {
        if (!generated || !supabase) return;
        /* RLS-fix 2026-06-12: insert zonder organization_id werd door de
           org_insert policy geweigerd → wizard kon nooit opslaan. */
        if (!orgId) {
            setError('Geen organisatie gevonden — ververs de pagina en probeer opnieuw.');
            return;
        }
        setSaving(true);
        try {
            // Build menu_selectie per gang from generated gerechten
            const menuSelectie: Record<string, any[]> = {};
            (generated.gerechten || []).forEach((g: any) => {
                const gangKey = (g.gang || 'hoofdgerecht').toLowerCase();
                if (!menuSelectie[gangKey]) menuSelectie[gangKey] = [];
                menuSelectie[gangKey].push({ naam: g.naam, gerecht_naam: g.naam, beschrijving: g.beschrijving });
            });

            /* Nummer: hoogste bestaande volgnummer + 1. De oude count+1-aanpak
               botste op offertes_org_nummer_unique zodra er ooit een offerte
               is verwijderd of een duplicaat-nummer bestond (fix 2026-06-12). */
            const y = new Date().getFullYear();
            const { data: nummerRows } = await supabase
                .from('offertes')
                .select('nummer')
                .like('nummer', `OFF-${y}-%`);
            const maxN = (nummerRows || []).reduce(function (mx: number, r: any) {
                const m = /^OFF-\d{4}-(\d+)/.exec(r.nummer || '');
                return m ? Math.max(mx, parseInt(m[1], 10)) : mx;
            }, 0);
            const nummer = `OFF-${y}-${String(maxN + 1).padStart(3, '0')}`;

            const notitie = `${generated.menu_naam || 'AI-gegenereerd menu'}${generated.thema ? ' — ' + generated.thema : ''}. ${(generated.gerechten || []).length} gangen samengesteld door AI op basis van jouw stijl.`;

            const pp = prijsPp ?? generated.adviesprijs_pp ?? Math.ceil((generated.totale_kostprijs_pp || 35) * 2);
            const payload: any = {
                organization_id: orgId,
                nummer,
                status: 'concept',
                client_naam: clientName,
                client_adres: clientAddress,
                datum: eventDate,
                aantal_gasten: gasten,
                aantal_vega: vegaCount,
                basis_prijs_pp: pp,
                menu_selectie: menuSelectie,
                notitie,
                /* Geld-bron: één menu-regel per persoon. Portal (aanbetaling),
                   event-hub (omzet/saldo) en factuur rekenen allemaal uit
                   items[] — leeg = overal €0 én klant kon accepteren zonder
                   aanbetaling (fix 2026-06-12). Gerecht-detail blijft in
                   menu_selectie voor de menuweergave. */
                items: [{
                    beschrijving: (generated.menu_naam || 'BBQ-menu') + ' — menuprijs per persoon (' + (generated.gerechten || []).length + ' gerechten)',
                    qty: gasten,
                    prijs: pp,
                    btw_category: 'food_catering',
                }],
                vaste_kosten: [],
            };

            const { data, error: insertErr } = await supabase.from('offertes').insert([payload]).select('id').single();
            if (insertErr) {
                setError(insertErr.message);
                setSaving(false);
                return;
            }

            /* Activation-tracking: AI-wizard gebruikt + first_offerte_concept (idempotent
               via trackOnce zodat alleen de allereerste offerte als first_* telt). */
            const { track, trackOnce } = await import('@/lib/track');
            track('ai_wizard_used', { offerteId: data?.id, gangen: (generated.gerechten || []).length });
            if (data?.id) trackOnce('first_offerte_concept', 'first_offerte_concept', { via: 'ai_wizard', offerteId: data.id });

            // Ook gerechten opslaan als ze nieuw zijn (optioneel, zodat ze in de pool komen)
            const newDishes = (generated.gerechten || []).filter((g: any) => !existingGerechten.some(eg => eg.naam.toLowerCase() === g.naam.toLowerCase()));
            if (newDishes.length > 0) {
                const rows = newDishes.map((d: any) => ({
                    organization_id: orgId,
                    naam: d.naam,
                    gang_slug: (d.gang || 'hoofdgerecht').toLowerCase(),
                    beschrijving: d.beschrijving,
                    tags: d.tags || [],
                    allergenen: d.allergenen || [],
                    kostprijs_pp: d.geschatte_kostprijs_pp || 0,
                    ingredienten: d.ingredienten || [],
                    bereidingswijze: Array.isArray(d.instructies) ? d.instructies.join('\n') : d.instructies,
                    actief: true,
                }));
                await supabase.from('gerechten').insert(rows);
            }

            /* Offerte is opgeslagen → draft is verbruikt, weggooien zodat
               een volgende wizard-open met een schoon scherm begint. */
            try { localStorage.removeItem(DRAFT_KEY); } catch { /* ignore */ }
            onSaved(data.id);
            setSaving(false);
            onClose();
        } catch (e: any) {
            setError(e.message || 'Onbekende fout');
            setSaving(false);
        }
    }

    if (!open) return null;

    return (
        <div className="ai-wizard-backdrop" style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.6)', zIndex: 1000, display: 'flex', justifyContent: 'center', alignItems: 'flex-start', paddingTop: 60, overflow: 'auto' }} onClick={onClose}>
            <div className="ai-wizard-panel" onClick={(e) => e.stopPropagation()} style={{ width: 'min(780px, 94vw)', background: 'var(--bg, #0a0a0d)', border: '1px solid var(--card-solid, #1a1a1e)', borderRadius: 16, overflow: 'hidden', display: 'flex', flexDirection: 'column', maxHeight: '85vh', marginBottom: 60 }}>
                <div style={{ padding: '20px 24px', borderBottom: '1px solid var(--card-solid, #1a1a1e)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <Sparkles size={16} style={{ color: GOLD }} />
                            <h2 style={{ fontFamily: 'Outfit, sans-serif', fontSize: 20, fontWeight: 400, color: 'var(--text)', margin: 0 }}>AI Offerte Wizard</h2>
                        </div>
                        <p style={{ fontSize: 11, color: 'var(--muted, #999)', margin: 0, marginTop: 2 }}>Rook stelt menu + prijs samen op basis van jouw {existingGerechten.length} gerechten</p>
                    </div>
                    <button onClick={onClose} aria-label="Sluit wizard" style={{ background: 'transparent', border: 'none', color: 'var(--muted, #999)', cursor: 'pointer', padding: 10, minWidth: 44, minHeight: 44, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', touchAction: 'manipulation' }}><X size={18} /></button>
                </div>

                {/* Step-indicator — mapt de 3 interne stappen naar de design-fases.
                    Brief = input · Opzet/Menu = generating · Versturen = preview. */}
                <div style={{ display: 'flex', alignItems: 'center', gap: 0, padding: '14px 24px', borderBottom: '1px solid var(--card-solid, #1a1a1e)' }}>
                    {(() => {
                        const fases = ['Brief', 'Menu', 'Versturen'];
                        const activeIdx = step === 'input' ? 0 : step === 'generating' ? 1 : 2;
                        return fases.map((f, i) => {
                            const done = i < activeIdx;
                            const active = i === activeIdx;
                            return (
                                <React.Fragment key={f}>
                                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                                        <span style={{
                                            width: 22, height: 22, borderRadius: 999, display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                                            fontSize: 11, fontWeight: 700, flexShrink: 0,
                                            background: done ? 'rgba(34,197,94,.15)' : active ? GOLD : 'transparent',
                                            border: done ? '1px solid var(--green)' : active ? `1px solid ${GOLD}` : '1px solid var(--border)',
                                            color: done ? 'var(--green)' : active ? '#0a0a0c' : 'var(--muted)',
                                        }}>{done ? <Check size={12} /> : i + 1}</span>
                                        <span style={{ fontSize: 12.5, fontWeight: active ? 700 : 500, color: active ? 'var(--text)' : done ? 'var(--muted)' : 'var(--muted-light, #777)' }}>{f}</span>
                                    </span>
                                    {i < fases.length - 1 && (
                                        <span style={{ flex: 1, height: 1, margin: '0 12px', background: done ? 'var(--green)' : 'var(--border)', opacity: done ? 0.5 : 1 }} />
                                    )}
                                </React.Fragment>
                            );
                        });
                    })()}
                </div>

                <style jsx>{`
                    @media (max-width: 767px) {
                        :global(.ai-wizard-backdrop) {
                            padding-top: 0 !important;
                            align-items: stretch !important;
                        }
                        :global(.ai-wizard-panel) {
                            width: 100vw !important;
                            max-width: 100vw !important;
                            max-height: 100vh !important;
                            min-height: 100vh !important;
                            border-radius: 0 !important;
                            margin-bottom: 0 !important;
                            padding-bottom: env(safe-area-inset-bottom, 0px) !important;
                        }
                    }
                `}</style>

                <div style={{ flex: 1, overflow: 'auto', padding: 24 }}>
                    {step === 'input' && (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                            <div>
                                <Label>Klantnaam</Label>
                                <input value={clientName} onChange={(e) => setClientName(e.target.value)} list="existing-klanten" placeholder="Bv. Mariel Velema of selecteer..." style={inputStyle} />
                                <datalist id="existing-klanten">
                                    {existingKlanten.map((k, i) => <option key={i} value={k.naam} />)}
                                </datalist>
                            </div>

                            <div>
                                <Label>Klantadres (optioneel)</Label>
                                <input value={clientAddress} onChange={(e) => setClientAddress(e.target.value)} placeholder="Straat + nr, postcode, plaats" style={inputStyle} />
                            </div>

                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
                                <div>
                                    <Label>Event datum</Label>
                                    <input type="date" value={eventDate} onChange={(e) => setEventDate(e.target.value)} style={inputStyle} />
                                </div>
                                <div>
                                    <Label>Aantal gasten</Label>
                                    <input type="number" min={1} max={500} value={gasten} onChange={(e) => setGasten(parseInt(e.target.value) || 20)} style={inputStyle} />
                                </div>
                                <div>
                                    <Label>Waarvan vega</Label>
                                    <input type="number" min={0} max={gasten} value={vegaCount} onChange={(e) => setVegaCount(parseInt(e.target.value) || 0)} style={inputStyle} />
                                </div>
                            </div>

                            <div>
                                <Label>Aantal gangen</Label>
                                <select value={gangen} onChange={(e) => setGangen(e.target.value)} style={inputStyle}>
                                    <option value="2">2 (hoofd + dessert)</option>
                                    <option value="3">3 (voorgerecht + hoofd + dessert)</option>
                                    <option value="4">4 (voor + hoofd + bijgerecht + dessert)</option>
                                    <option value="5">5 (amuse + voor + hoofd + kaas + dessert)</option>
                                </select>
                            </div>

                            <div>
                                <Label>Wensen / thema (voor AI)</Label>
                                <textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} rows={3}
                                    placeholder="Bv. Stoer BBQ, vleesrijk, met pittige sauzen. Feestelijk, maar niet formeel."
                                    style={{ ...inputStyle, fontFamily: 'inherit', resize: 'vertical' }} />
                            </div>

                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                                {[
                                    'Klassiek BBQ met alle toeters en bellen',
                                    'Vega/vegan friendly menu',
                                    'Aziatisch fusion',
                                    'Stoer vlees-zwaar menu',
                                    'Lichte zomerse opzet',
                                ].map(ex => (
                                    <button key={ex} onClick={() => setPrompt(ex)}
                                        style={{ padding: '6px 10px', borderRadius: 6, border: '1px solid var(--card-solid, #1a1a1e)', background: 'var(--card, #15151a)', color: 'var(--muted, #999)', fontSize: 11, cursor: 'pointer' }}>
                                        {ex}
                                    </button>
                                ))}
                            </div>

                            {error && (
                                <div style={{ padding: 10, borderRadius: 8, background: 'rgba(239,68,68,.1)', border: '1px solid rgba(239,68,68,.3)', fontSize: 12, color: 'var(--red)', display: 'flex', gap: 8 }}>
                                    <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 1 }} />
                                    <span>{error}</span>
                                </div>
                            )}

                            <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
                                <button onClick={onClose} style={{ padding: '10px 16px', borderRadius: 10, border: '1px solid var(--card-solid, #1a1a1e)', background: 'var(--card, #15151a)', color: 'var(--text)', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>Annuleren</button>
                                <button onClick={generate} disabled={!clientName.trim()}
                                    style={{ flex: 1, padding: '10px 16px', borderRadius: 10, background: clientName.trim() ? '#fff' : 'rgba(255,255,255,.3)', color: '#000', fontSize: 12, fontWeight: 700, cursor: clientName.trim() ? 'pointer' : 'not-allowed', border: 'none', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
                                    <Sparkles size={14} /> Genereer offerte
                                </button>
                            </div>
                        </div>
                    )}

                    {step === 'generating' && (
                        <div style={{ padding: 60, textAlign: 'center' }}>
                            <Loader2 size={32} className="spin" style={{ color: GOLD, margin: '0 auto 16px' }} />
                            <div style={{ fontSize: 15, fontWeight: 600, color: 'var(--text)', marginBottom: 6 }}>Rook denkt na over jouw menu...</div>
                            <div style={{ fontSize: 12, color: 'var(--muted, #999)' }}>Meestal 30–60 seconden. Rook houdt rekening met je bestaande gerechten, prijs-per-persoon en gangen-indeling.</div>
                            <style>{`.spin{animation:spin 1s linear infinite}@keyframes spin{to{transform:rotate(360deg)}}`}</style>
                        </div>
                    )}

                    {step === 'preview' && generated && (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                            <div style={{ padding: 12, borderRadius: 10, background: 'rgba(34,197,94,.08)', border: '1px solid rgba(34,197,94,.25)', display: 'flex', gap: 10, alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' }}>
                                <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                                    <Check size={18} style={{ color: '#22c55e' }} />
                                    <span style={{ fontSize: 12, color: 'var(--text)', fontWeight: 600 }}>Menu bedacht — check en sla op als concept-offerte</span>
                                </div>
                                <AiBadge model="claude-sonnet-4-6" inline />
                            </div>

                            <div>
                                <h3 style={{ fontFamily: 'Outfit, sans-serif', fontSize: 22, fontWeight: 600, color: 'var(--text)', margin: 0 }}>{generated.menu_naam || 'Nieuwe offerte'}</h3>
                                {generated.thema && <p style={{ fontSize: 12, color: 'var(--muted, #999)', marginTop: 4, marginBottom: 0 }}>{generated.thema}</p>}
                            </div>

                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8 }}>
                                <Stat icon={Users} label="Gasten" value={`${gasten}`} />
                                <Stat icon={Calendar} label="Datum" value={eventDate} />
                                <Stat icon={Euro} label="Kost/p" value={generated.totale_kostprijs_pp ? `${formatEur(Number(generated.totale_kostprijs_pp))}` : '—'} />
                                <Stat icon={Euro} label="Advies/p" value={generated.adviesprijs_pp ? `${formatEur(Number(generated.adviesprijs_pp))}` : '—'} highlight />
                            </div>

                            {(() => {
                                const kost = Number(generated.totale_kostprijs_pp) || 0;
                                const aiSuggest = Number(generated.adviesprijs_pp) || Math.ceil(kost * 2) || 0;
                                const huidig = prijsPp ?? aiSuggest;
                                const margePp = huidig - kost;
                                const margePct = huidig > 0 ? (margePp / huidig) * 100 : 0;
                                const margeColor = margePct >= 40 ? '#22c55e' : margePct >= 30 ? '#f59e0b' : 'var(--red)';
                                const aangepast = prijsPp !== null && Math.round(prijsPp) !== Math.round(aiSuggest);
                                const adjust = (delta: number) => setPrijsPp(Math.max(0, Math.round((huidig + delta) * 100) / 100));
                                return (
                                    <div style={{ padding: 14, borderRadius: 10, background: 'linear-gradient(135deg, rgba(196,163,90,.12), color-mix(in srgb, var(--text) 2%, transparent))', border: '1px solid rgba(196,163,90,.25)' }}>
                                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, flexWrap: 'wrap', gap: 6 }}>
                                            <div style={{ fontSize: 10, fontWeight: 700, color: GOLD, textTransform: 'uppercase', letterSpacing: '.15em' }}>Prijs per persoon</div>
                                            {kost > 0 && (
                                                <div style={{ fontSize: 11, fontWeight: 700, color: margeColor, fontVariantNumeric: 'tabular-nums' }}>
                                                    Marge {formatPercent(margePct, 0)} ({formatEur(margePp)}/p)
                                                </div>
                                            )}
                                        </div>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
                                            <button type="button" onClick={() => adjust(-2.5)} aria-label="€2,50 minder"
                                                style={{ minWidth: 44, height: 44, borderRadius: 10, border: '1px solid rgba(196,163,90,.3)', background: 'rgba(196,163,90,.08)', color: GOLD, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
                                                <Minus size={16} />
                                            </button>
                                            <div style={{ flex: 1, position: 'relative' }}>
                                                <span style={{ position: 'absolute', left: 14, top: '50%', transform: 'translateY(-50%)', fontSize: 18, fontWeight: 500, color: GOLD, pointerEvents: 'none' }}>€</span>
                                                <input
                                                    type="number" min={0} step={0.5}
                                                    value={huidig}
                                                    onChange={(e) => setPrijsPp(parseFloat(e.target.value) || 0)}
                                                    style={{ width: '100%', height: 44, paddingLeft: 30, paddingRight: 12, borderRadius: 10, border: '1px solid rgba(196,163,90,.3)', background: 'rgba(0,0,0,.25)', color: GOLD, fontSize: 22, fontFamily: 'Outfit, sans-serif', fontWeight: 500, fontVariantNumeric: 'tabular-nums', textAlign: 'center', outline: 'none' }}
                                                />
                                            </div>
                                            <button type="button" onClick={() => adjust(2.5)} aria-label="€2,50 meer"
                                                style={{ minWidth: 44, height: 44, borderRadius: 10, border: '1px solid rgba(196,163,90,.3)', background: 'rgba(196,163,90,.08)', color: GOLD, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
                                                <Plus size={16} />
                                            </button>
                                        </div>
                                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', flexWrap: 'wrap', gap: 6 }}>
                                            <div>
                                                <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--muted, #999)', textTransform: 'uppercase', letterSpacing: '.15em' }}>Totaal offerte</div>
                                                <div style={{ fontSize: 24, fontFamily: 'Outfit, sans-serif', fontWeight: 500, color: GOLD, fontVariantNumeric: 'tabular-nums' }}>
                                                    {formatEur((huidig * gasten))}
                                                </div>
                                            </div>
                                            <div style={{ fontSize: 11, color: 'var(--muted, #999)', textAlign: 'right' }}>
                                                {gasten} gasten × {formatEur(huidig)}
                                                {aangepast && (
                                                    <button type="button" onClick={() => setPrijsPp(aiSuggest)}
                                                        style={{ display: 'block', marginLeft: 'auto', marginTop: 4, padding: '2px 6px', borderRadius: 4, border: 'none', background: 'transparent', color: GOLD, fontSize: 10, cursor: 'pointer', textDecoration: 'underline' }}>
                                                        ↺ AI-advies ({formatEur(aiSuggest)})
                                                    </button>
                                                )}
                                            </div>
                                        </div>
                                    </div>
                                );
                            })()}

                            {/* Carbon-footprint preview — Pillar #2 + 2026-trend. */}
                            {(() => {
                                const allIngredients = (generated.gerechten || []).flatMap(function (g: any) {
                                    const list = Array.isArray(g.ingredienten) ? g.ingredienten : [];
                                    /* AI levert batch-hoeveelheden (heel event); estimateCarbon
                                       verwacht per-portie. Zonder deling telt 8 kg varkensschouder
                                       als 8 kg p.p. → eco-score ~×60 te hoog (gemeten: "374,7 kg
                                       CO₂e per portie", fix 2026-06-12). */
                                    const porties = Number(g.porties) > 0 ? Number(g.porties) : (gasten || 1);
                                    return list.map(function (ing: any) {
                                        return ing && typeof ing.hoeveelheid === 'number'
                                            ? { ...ing, hoeveelheid: ing.hoeveelheid / porties }
                                            : ing;
                                    });
                                });
                                if (allIngredients.length === 0) return null;
                                return (
                                    <CarbonScoreCard
                                        ingredients={allIngredients}
                                        gasten={gasten}
                                    />
                                );
                            })()}

                            <div>
                                {(() => {
                                    const totalCites = (generated.gerechten || []).reduce(
                                        (acc: number, g: any) => acc + (Array.isArray(g.inspired_by) ? g.inspired_by.length : 0),
                                        0,
                                    );
                                    return (
                                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                                            <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--muted, #999)', textTransform: 'uppercase', letterSpacing: '.15em' }}>
                                                Menu · {(generated.gerechten || []).length} gerechten
                                            </div>
                                            {totalCites > 0 && (
                                                <div title="AI baseert zich op jouw bestaande gerechten — klik op een chip om de bron te zien"
                                                    style={{ fontSize: 10, fontWeight: 600, color: GOLD, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                                                    <BookOpen size={11} /> {totalCites} bronvermelding{totalCites === 1 ? '' : 'en'}
                                                </div>
                                            )}
                                        </div>
                                    );
                                })()}
                                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                                    {(generated.gerechten || []).map((g: any, i: number) => {
                                        const sources: string[] = Array.isArray(g.inspired_by) ? g.inspired_by.filter((s: any) => typeof s === 'string' && s.trim()) : [];
                                        return (
                                            <div key={i} style={{ padding: 10, borderRadius: 8, background: 'var(--card, #15151a)', border: '1px solid var(--card-solid, #1a1a1e)', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
                                                <div style={{ flex: 1 }}>
                                                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 2 }}>
                                                        <span style={{ fontSize: 9, fontWeight: 700, letterSpacing: '.1em', textTransform: 'uppercase', padding: '1px 5px', borderRadius: 3, background: 'color-mix(in srgb, var(--text) 5%, transparent)', border: '1px solid color-mix(in srgb, var(--text) 10%, transparent)', color: 'var(--muted, #999)' }}>{g.gang || g.categorie || '—'}</span>
                                                    </div>
                                                    <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text)' }}>{g.naam}</div>
                                                    {g.beschrijving && <div style={{ fontSize: 11, color: 'var(--muted, #999)', marginTop: 2 }}>{g.beschrijving}</div>}
                                                    {sources.length > 0 && (
                                                        <div style={{ marginTop: 6, display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                                                            {sources.slice(0, 3).map((src, j) => (
                                                                <span key={j}
                                                                    title={`Bron uit jouw repertoire: ${src}`}
                                                                    style={{ display: 'inline-flex', alignItems: 'center', gap: 3, fontSize: 9, fontWeight: 600, padding: '2px 6px', borderRadius: 4, background: 'rgba(196,163,90,.08)', border: '1px solid rgba(196,163,90,.25)', color: GOLD }}>
                                                                    <BookOpen size={8} /> {src}
                                                                </span>
                                                            ))}
                                                        </div>
                                                    )}
                                                </div>
                                                {g.geschatte_kostprijs_pp && (
                                                    <span style={{ fontSize: 11, color: GOLD, fontVariantNumeric: 'tabular-nums', fontWeight: 700, whiteSpace: 'nowrap' }}>{formatEur(Number(g.geschatte_kostprijs_pp))}/p</span>
                                                )}
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>

                            {error && (
                                <div style={{ padding: 10, borderRadius: 8, background: 'rgba(239,68,68,.1)', border: '1px solid rgba(239,68,68,.3)', fontSize: 12, color: 'var(--red)' }}>{error}</div>
                            )}

                            {/* BTW-disclaimer — hard rule: AI suggereert prijs, BTW-splits worden
                                server-side berekend uit BTW_RULES_2026, nooit door het model. */}
                            <div style={{ display: 'flex', alignItems: 'center', gap: 7, padding: '9px 12px', borderRadius: 8, background: 'rgba(196,163,90,.06)', border: '1px solid rgba(196,163,90,.2)', fontSize: 11.5, color: 'var(--muted)' }}>
                                <Check size={13} style={{ color: GOLD, flexShrink: 0 }} />
                                <span>BTW (9% eten · 21% drank &amp; service) wordt <strong style={{ color: 'var(--text)' }}>server-side berekend</strong> bij het opslaan — niet door de AI.</span>
                            </div>

                            <div style={{ display: 'flex', gap: 8, position: 'sticky', bottom: 0, paddingTop: 10, background: 'var(--bg, #0a0a0d)' }}>
                                <button onClick={() => setStep('input')} style={{ padding: '10px 16px', borderRadius: 10, border: '1px solid var(--card-solid, #1a1a1e)', background: 'var(--card, #15151a)', color: 'var(--text)', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>Opnieuw</button>
                                <button onClick={saveAsOfferte} disabled={saving}
                                    style={{ flex: 1, padding: '10px 16px', borderRadius: 10, background: GOLD, color: '#000', border: 'none', fontSize: 12, fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
                                    {saving ? <><Loader2 size={14} className="spin" /> Offerte opslaan...</> : <><ArrowRight size={14} /> Opslaan als concept-offerte</>}
                                </button>
                            </div>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}

function Label({ children }: { children: React.ReactNode }) {
    return <label style={{ fontSize: 11, fontWeight: 700, color: 'var(--muted, #999)', textTransform: 'uppercase', letterSpacing: '.1em', marginBottom: 6, display: 'block' }}>{children}</label>;
}

function Stat({ icon: Icon, label, value, highlight }: { icon: any; label: string; value: string; highlight?: boolean }) {
    return (
        <div style={{ padding: 10, borderRadius: 8, background: 'var(--card, #15151a)', border: '1px solid var(--card-solid, #1a1a1e)' }}>
            <div style={{ fontSize: 9, fontWeight: 700, color: 'var(--muted, #999)', textTransform: 'uppercase', letterSpacing: '.1em', marginBottom: 4, display: 'flex', alignItems: 'center', gap: 4 }}>
                <Icon size={10} /> {label}
            </div>
            <div style={{ fontSize: 14, fontWeight: 700, color: highlight ? GOLD : '#fff', fontVariantNumeric: 'tabular-nums' }}>{value}</div>
        </div>
    );
}

const inputStyle: React.CSSProperties = {
    width: '100%',
    padding: '8px 12px',
    borderRadius: 8,
    border: '1px solid var(--card-solid, #1a1a1e)',
    background: 'var(--color-bg-deep, #0d0d10)',
    color: 'var(--text)',
    fontSize: 13,
    outline: 'none',
    fontFamily: 'inherit',
};
