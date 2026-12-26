'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Check, Minus, Plus, Thermometer, Printer, Mic, MicOff } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useOrg } from '@/lib/OrgContext';
import { MobileSafeBottom } from '@/components/mobile';
import { useToast } from '@/components/Toast';
import { printTempRecordLabel } from '@/lib/printLabel';
import { printCanvas, usePrinters, werkstationPrinter } from '@/lib/labelprinter/client';
import { parseVoiceHaccp } from '@/lib/voiceHaccpParser';

/**
 * SF-3 — HACCP Field Mode
 *
 * Tablet/handschoen-vriendelijke variant van de HACCP-pagina.
 * Doel: temperatuur loggen in ≤3 taps, alle targets ≥ 56px.
 *
 * Niet bedoeld als vervanging van /haccp (volledige module),
 * maar als snelle invoer-modus voor de keuken-tablet.
 */

const PRESETS = [
  { label: 'Kip', wat: 'Kip', defaultTemp: 4 },
  { label: 'Vis', wat: 'Vis', defaultTemp: 2 },
  { label: 'Rundvlees', wat: 'Rundvlees', defaultTemp: 4 },
  { label: 'Varkensvlees', wat: 'Varkensvlees', defaultTemp: 4 },
  { label: 'Salade', wat: 'Salade', defaultTemp: 5 },
  { label: 'Dessert', wat: 'Dessert', defaultTemp: 4 },
  { label: 'Anders', wat: '', defaultTemp: 4 },
];

const CHECK_TYPES = [
  { id: 'koeling', label: 'Koeling', range: [-2, 7] },
  { id: 'vriezer', label: 'Vriezer', range: [-30, -15] },
  { id: 'kerntemp', label: 'Kerntemp', range: [55, 80] },
  { id: 'serveer', label: 'Serveren', range: [55, 75] },
];

export default function HaccpFieldPage() {
  const { orgId, organization } = useOrg();
  const showToast = useToast();
  const [presetIdx, setPresetIdx] = useState<number | null>(null);
  const [customWat, setCustomWat] = useState('');
  const [temp, setTemp] = useState<number>(4);
  const [checkType, setCheckType] = useState<string>('koeling');
  const [chef, setChef] = useState('');
  const [notitie, setNotitie] = useState('');
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [lastSaved, setLastSaved] = useState<{
    id?: number; wat: string; temp: number; datum: string; tijd: string;
    check_type: string; chef: string | null; status: 'ok' | 'afwijking';
  } | null>(null);
  const [recent, setRecent] = useState<{ id: number; wat: string; temp: number; tijd: string }[]>([]);

  // Load recent logs (last 5)
  useEffect(function () {
    if (!orgId || !supabase) return;
    supabase
      .from('haccp_records')
      .select('id,wat,temp,tijd,datum')
      .eq('organization_id', orgId)
      .not('confirmed_by_user_id', 'is', null)
      .order('created_at', { ascending: false })
      .limit(5)
      .then(function (res) {
        if (res.data) setRecent(res.data);
      });
  }, [orgId, savedAt]);

  function selectPreset(i: number) {
    setPresetIdx(i);
    const p = PRESETS[i];
    if (p.wat) setCustomWat('');
    setTemp(p.defaultTemp);
  }

  function adjustTemp(delta: number) {
    setTemp(function (t) {
      const next = +(t + delta).toFixed(1);
      return Math.max(-30, Math.min(99, next));
    });
  }

  async function handleSave() {
    if (!orgId || !supabase) return;
    const watFinal = (presetIdx !== null && PRESETS[presetIdx].wat) || customWat.trim();
    if (!watFinal) {
      showToast('Kies een preset of vul een productnaam in', 'warning');
      return;
    }

    const sel = CHECK_TYPES.find(function (c) { return c.id === checkType; });
    const inRange = sel ? temp >= sel.range[0] && temp <= sel.range[1] : true;

    setSaving(true);
    const now = new Date();
    const datum = now.toISOString().slice(0, 10);
    const tijd = now.toTimeString().slice(0, 5);
    const statusVal: 'ok' | 'afwijking' = inRange ? 'ok' : 'afwijking';
    /* De constraint ck_human_confirmed eist een mens achter een handmatige
       meting (auto_logged=false → confirmed_by_user_id). Zonder dit veld
       weigerde de database elke veldmeting sinds 2026-05-18. */
    const { data: { user } } = await supabase.auth.getUser();
    const { data: inserted, error } = await supabase.from('haccp_records').insert({
      organization_id: orgId,
      confirmed_by_user_id: user?.id ?? null,
      datum,
      tijd,
      wat: watFinal,
      temp,
      type: 'temperatuur',
      check_type: checkType,
      chef: chef || null,
      notitie: notitie || null,
      status: statusVal,
      auto_logged: false,
    }).select('id').maybeSingle();
    setSaving(false);
    if (error) {
      showToast('Opslaan mislukt: ' + error.message, 'error');
      return;
    }
    setSavedAt(now.toISOString());
    setLastSaved({
      id: inserted?.id,
      wat: watFinal,
      temp,
      datum,
      tijd,
      check_type: checkType,
      chef: chef || null,
      status: statusVal,
    });
    // reset minimal velden — chef en preset blijven om snel volgend log te doen
    setNotitie('');
  }

  /* Is er een Zebra voor dit apparaat, dan gaat de sticker daarheen; anders
     zoals altijd delen/downloaden als PNG. */
  const { printers } = usePrinters();
  const zebra = werkstationPrinter(printers);

  async function handlePrintSticker() {
    if (!lastSaved) return;
    const data = { ...lastSaved, org_naam: organization?.name || null, record_id: lastSaved.id ?? null };
    if (!zebra) { printTempRecordLabel(data); return; }
    const canvas = printTempRecordLabel(data, 'canvas');
    if (!canvas) return;
    try {
      const r = await printCanvas('haccp_sticker', canvas, zebra, { referentie: { haccp_record_id: lastSaved.id ?? null, wat: lastSaved.wat } });
      showToast(r.uitkomst.status === 'success' ? 'Sticker geprint op de Zebra' : (r.tekst ?? 'Printen mislukt'), r.uitkomst.status === 'success' ? 'success' : 'error');
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Printen mislukt', 'error');
    }
  }

  /* Voice-HACCP — Pillar #4 / Lars-persona. Web Speech API → parse → autofill.
     Chrome/Edge ondersteunen webkitSpeechRecognition. Bij iOS Safari / Firefox
     verbergen we de knop. Fallback: handmatig invullen blijft altijd werken. */
  const [voiceListening, setVoiceListening] = useState(false);
  const [voiceSupported, setVoiceSupported] = useState(false);
  const [voiceTranscript, setVoiceTranscript] = useState<string | null>(null);
  const recognitionRef = useRef<any>(null);

  useEffect(function () {
    if (typeof window === 'undefined') return;
    const w: any = window;
    const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
    setVoiceSupported(!!Ctor);
  }, []);

  function startVoiceCapture() {
    if (typeof window === 'undefined') return;
    const w: any = window;
    const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Ctor) {
      showToast('Spraak-invoer niet ondersteund op dit apparaat', 'warning');
      return;
    }
    try {
      const rec = new Ctor();
      rec.lang = 'nl-NL';
      rec.continuous = false;
      rec.interimResults = false;
      rec.maxAlternatives = 1;

      rec.onresult = function (event: any) {
        const transcript: string = event.results?.[0]?.[0]?.transcript || '';
        setVoiceTranscript(transcript);
        const parsed = parseVoiceHaccp(transcript);
        if (parsed.confidence < 0.5) {
          showToast('Niet begrepen: "' + transcript.slice(0, 60) + '" — probeer opnieuw of vul handmatig in.', 'warning');
          return;
        }
        // Apply detected fields
        if (parsed.wat) {
          const idx = PRESETS.findIndex(function (p) { return p.wat === parsed.wat; });
          if (idx >= 0) selectPreset(idx);
          else { setPresetIdx(PRESETS.length - 1); setCustomWat(parsed.wat); }
        }
        if (parsed.temp != null) setTemp(parsed.temp);
        if (parsed.check_type) setCheckType(parsed.check_type);
        showToast(
          'Verstaan: ' + (parsed.wat || '?') + ' ' + (parsed.temp != null ? parsed.temp + '°C' : '') + ' (' + (parsed.check_type || '?') + ')',
          parsed.confidence >= 0.9 ? 'success' : 'info',
        );
      };
      rec.onerror = function (event: any) {
        setVoiceListening(false);
        showToast('Spraak-fout: ' + (event.error || 'onbekend'), 'error');
      };
      rec.onend = function () { setVoiceListening(false); };

      recognitionRef.current = rec;
      setVoiceTranscript(null);
      setVoiceListening(true);
      rec.start();
    } catch (e: any) {
      setVoiceListening(false);
      showToast('Spraak-start mislukt: ' + (e.message || ''), 'error');
    }
  }

  function stopVoiceCapture() {
    try { recognitionRef.current?.stop(); } catch { /* */ }
    setVoiceListening(false);
  }

  return (
    <MobileSafeBottom as="div" className="min-h-screen bg-[var(--color-bg-primary)] text-[var(--text)] p-4 md:p-8">
      {/* Header */}
      <div className="max-w-[900px] mx-auto flex items-center justify-between mb-6 gap-3">
        <Link href="/haccp" className="inline-flex items-center gap-2 px-3 sm:px-4 py-3 rounded-lg text-[14px] text-[var(--muted)] hover:text-[var(--text)] no-underline shrink-0 touch-manipulation" style={{ minHeight: 56 }}>
          <ArrowLeft className="w-5 h-5" />
          Terug
        </Link>
        <div className="text-right min-w-0">
          <div className="text-[16px] sm:text-[18px] font-bold truncate">HACCP — Veldmodus</div>
          <div className="text-[11px] sm:text-[12px] text-[var(--muted)]">Snelle temperatuur-logging</div>
        </div>
      </div>

      <div className="max-w-[900px] mx-auto grid md:grid-cols-[1fr_320px] gap-6">
        {/* Hoofd-formulier */}
        <div className="rounded-2xl border border-[var(--card-solid)] bg-[var(--card)] p-5 md:p-7">
          {/* Stap 1: chef */}
          <label htmlFor="haccp-field-chef" className="block text-[12px] uppercase tracking-[0.15em] text-[var(--muted)] mb-2">Chef (optioneel)</label>
          <input
            id="haccp-field-chef"
            type="text"
            inputMode="text"
            autoCapitalize="words"
            autoComplete="given-name"
            value={chef}
            onChange={function (e) { setChef(e.target.value); }}
            placeholder="Bv. Bas"
            className="w-full px-4 mb-6 rounded-lg bg-[var(--color-bg-deep)] border border-[var(--card-solid)] text-[var(--text)] text-[16px]"
            style={{ minHeight: 56 }}
          />

          {/* Voice-capture rij — verschijnt alleen op Chrome/Edge. Eén tap →
              Web Speech API transcribeert NL → parseVoiceHaccp vult de form. */}
          {voiceSupported && (
            <div className="mb-5 flex items-center gap-3">
              <button
                type="button"
                onClick={voiceListening ? stopVoiceCapture : startVoiceCapture}
                className={`inline-flex items-center justify-center gap-2 rounded-xl text-[14px] font-bold transition-all touch-manipulation ${voiceListening ? 'bg-red-500/15 text-red-300 border-2 border-red-500/40 animate-pulse' : 'bg-[var(--color-accent-gold)]/15 text-[var(--color-accent-gold)] border-2 border-[var(--color-accent-gold)]/40 hover:bg-[var(--color-accent-gold)]/25'}`}
                style={{ minHeight: 56, minWidth: 56, paddingInline: 16 }}
                aria-label={voiceListening ? 'Stop spraak-opname' : 'Start spraak-opname voor temperatuur-log'}
              >
                {voiceListening ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
                <span className="hidden sm:inline">{voiceListening ? 'Luistert...' : 'Spreek log in'}</span>
              </button>
              <div className="flex-1 text-[11px] text-[var(--muted)] leading-snug">
                {voiceListening
                  ? 'Zeg bv. "kerntemp kip vijfenzeventig graden".'
                  : voiceTranscript
                    ? <>Verstaan: <span className="text-[var(--text)] italic">"{voiceTranscript}"</span></>
                    : 'Tap mic en zeg type + product + temperatuur.'}
              </div>
            </div>
          )}

          {/* Stap 2: preset */}
          <label className="block text-[12px] uppercase tracking-[0.15em] text-[var(--muted)] mb-3">Wat meet je?</label>
          <div className="grid grid-cols-2 md:grid-cols-3 gap-3 mb-3">
            {PRESETS.map(function (p, i) {
              const active = presetIdx === i;
              return (
                <button
                  key={p.label}
                  onClick={function () { selectPreset(i); }}
                  className={`rounded-xl text-[15px] font-bold transition-all ${active ? 'bg-[var(--color-accent-gold)] text-black border-2 border-[var(--color-accent-gold)]' : 'bg-[var(--color-bg-deep)] text-[var(--text)] border-2 border-[var(--card-solid)] hover:border-[var(--color-accent-gold)]/50'}`}
                  style={{ minHeight: 64 }}
                >
                  {p.label}
                </button>
              );
            })}
          </div>
          {presetIdx !== null && !PRESETS[presetIdx].wat && (
            <input
              type="text"
              inputMode="text"
              autoCapitalize="words"
              value={customWat}
              onChange={function (e) { setCustomWat(e.target.value); }}
              placeholder="Naam product..."
              className="w-full px-4 mb-6 rounded-lg bg-[var(--color-bg-deep)] border border-[var(--card-solid)] text-[var(--text)] text-[16px]"
              style={{ minHeight: 56 }}
              autoFocus
              aria-label="Naam van het gemeten product"
            />
          )}

          {/* Stap 3: check type */}
          <label className="block mt-6 text-[12px] uppercase tracking-[0.15em] text-[var(--muted)] mb-3">Type meting</label>
          <div className="grid grid-cols-2 gap-2 mb-6">
            {CHECK_TYPES.map(function (c) {
              const active = checkType === c.id;
              return (
                <button
                  key={c.id}
                  onClick={function () { setCheckType(c.id); }}
                  className={`rounded-lg text-[13px] font-medium transition-all ${active ? 'bg-[var(--color-accent-gold)]/15 text-[var(--color-accent-gold)] border-2 border-[var(--color-accent-gold)]' : 'bg-[var(--color-bg-deep)] text-[var(--text)] border-2 border-[var(--card-solid)]'}`}
                  style={{ minHeight: 56 }}
                >
                  <div className="font-bold">{c.label}</div>
                  <div className="text-[10px] opacity-70">{c.range[0]}°C – {c.range[1]}°C</div>
                </button>
              );
            })}
          </div>

          {/* Stap 4: temperatuur — phone toont 3-knop rij (-1, display, +1) met ±5 als kleine pillen erboven; tablet+ houdt 5-knop rij */}
          <label className="block text-[12px] uppercase tracking-[0.15em] text-[var(--muted)] mb-3">Temperatuur</label>

          {/* ±5 als pillen — alleen op phone (waar 5-knop niet past). Op tablet+ staan ze inline in de hoofdrij. */}
          <div className="flex justify-center gap-3 mb-3 md:hidden">
            <button
              onClick={function () { adjustTemp(-5); }}
              className="rounded-lg bg-[var(--color-bg-deep)] border-2 border-[var(--card-solid)] text-[var(--text)] text-[14px] font-bold touch-manipulation"
              style={{ minWidth: 96, minHeight: 44 }}
              aria-label="Verlaag temperatuur 5 graden"
            >
              −5°
            </button>
            <button
              onClick={function () { adjustTemp(5); }}
              className="rounded-lg bg-[var(--color-bg-deep)] border-2 border-[var(--card-solid)] text-[var(--text)] text-[14px] font-bold touch-manipulation"
              style={{ minWidth: 96, minHeight: 44 }}
              aria-label="Verhoog temperatuur 5 graden"
            >
              +5°
            </button>
          </div>

          <div className="flex items-center justify-center gap-2 sm:gap-3 mb-6">
            {/* -5 alleen op tablet+ (md+) */}
            <button
              onClick={function () { adjustTemp(-5); }}
              className="hidden md:inline-flex items-center justify-center rounded-xl bg-[var(--color-bg-deep)] border-2 border-[var(--card-solid)] text-[var(--text)] text-[18px] font-bold hover:border-red-500/50 touch-manipulation"
              style={{ minWidth: 72, minHeight: 72 }}
              aria-label="Verlaag temperatuur 5 graden"
            >
              -5
            </button>
            <button
              onClick={function () { adjustTemp(-1); }}
              className="rounded-xl bg-[var(--color-bg-deep)] border-2 border-[var(--card-solid)] text-[var(--text)] hover:border-red-500/50 touch-manipulation"
              style={{ minWidth: 64, minHeight: 64 }}
              aria-label="Verlaag temperatuur 1 graad"
            >
              <Minus className="w-6 h-6 mx-auto" />
            </button>
            <div className="flex-1 min-w-0 text-center px-3 sm:px-4 py-4 sm:py-5 rounded-xl bg-[var(--color-accent-gold)]/8 border-2 border-[var(--color-accent-gold)]/40">
              <div className="text-[36px] sm:text-[44px] font-extralight text-[var(--text)] tabular-nums leading-none">
                {temp.toFixed(1)}<span className="text-[20px] sm:text-[24px] text-[var(--muted)]">°C</span>
              </div>
            </div>
            <button
              onClick={function () { adjustTemp(1); }}
              className="rounded-xl bg-[var(--color-bg-deep)] border-2 border-[var(--card-solid)] text-[var(--text)] hover:border-emerald-500/50 touch-manipulation"
              style={{ minWidth: 64, minHeight: 64 }}
              aria-label="Verhoog temperatuur 1 graad"
            >
              <Plus className="w-6 h-6 mx-auto" />
            </button>
            {/* +5 alleen op tablet+ */}
            <button
              onClick={function () { adjustTemp(5); }}
              className="hidden md:inline-flex items-center justify-center rounded-xl bg-[var(--color-bg-deep)] border-2 border-[var(--card-solid)] text-[var(--text)] text-[18px] font-bold hover:border-emerald-500/50 touch-manipulation"
              style={{ minWidth: 72, minHeight: 72 }}
              aria-label="Verhoog temperatuur 5 graden"
            >
              +5
            </button>
          </div>

          {/* Notitie (optioneel) */}
          <label className="block text-[12px] uppercase tracking-[0.15em] text-[var(--muted)] mb-2">Notitie (optioneel)</label>
          <textarea
            value={notitie}
            onChange={function (e) { setNotitie(e.target.value); }}
            placeholder="Bv. afwijking opgemerkt, container vervangen..."
            className="w-full px-4 py-3 mb-6 rounded-lg bg-[var(--color-bg-deep)] border border-[var(--card-solid)] text-[var(--text)] text-[14px]"
            rows={2}
          />

          {/* Save button */}
          <button
            onClick={handleSave}
            disabled={saving}
            className="w-full rounded-xl bg-[var(--color-accent-gold)] text-black font-bold text-[16px] flex items-center justify-center gap-2 disabled:opacity-40 touch-manipulation"
            style={{ minHeight: 72 }}
          >
            <Thermometer className="w-5 h-5" />
            {saving ? 'Opslaan...' : 'LOG TEMPERATUUR'}
          </button>

          {savedAt && (
            <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-2 text-[13px] text-emerald-400">
                <Check className="w-4 h-4" />
                Opgeslagen om {new Date(savedAt).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' })}
              </div>
              {lastSaved && (
                <button
                  type="button"
                  onClick={() => void handlePrintSticker()}
                  className="inline-flex items-center justify-center gap-2 px-4 py-3 rounded-lg text-[13px] font-bold bg-[var(--card-solid)] hover:bg-[var(--card-solid)]/80 text-[var(--text)] border border-[var(--card-solid)] touch-manipulation"
                  style={{ minHeight: 56 }}
                >
                  <Printer className="w-4 h-4" />
                  Print sticker
                </button>
              )}
            </div>
          )}
        </div>

        {/* Recent logs sidebar */}
        <div className="rounded-2xl border border-[var(--card-solid)] bg-[var(--card)] p-5 h-fit">
          <div className="text-[12px] uppercase tracking-[0.15em] font-bold text-[var(--muted)] mb-4">Laatste 5 logs</div>
          {recent.length === 0 ? (
            <div className="text-[12px] text-[var(--muted)] italic">Nog geen logs vandaag.</div>
          ) : (
            <div className="flex flex-col gap-3">
              {recent.map(function (r) {
                return (
                  <div key={r.id} className="rounded-lg bg-[var(--color-bg-deep)] p-3">
                    <div className="text-[14px] font-bold text-[var(--text)]">{r.wat}</div>
                    <div className="text-[18px] text-[var(--color-accent-gold)] font-light tabular-nums">{r.temp}°C</div>
                    <div className="text-[11px] text-[var(--muted)]">{r.tijd}</div>
                  </div>
                );
              })}
            </div>
          )}
          <Link
            href="/haccp"
            className="mt-4 block text-center text-[12px] text-[var(--color-accent-gold)] hover:brightness-110 no-underline"
          >
            Volledige HACCP-module →
          </Link>
        </div>
      </div>
    </MobileSafeBottom>
  );
}
