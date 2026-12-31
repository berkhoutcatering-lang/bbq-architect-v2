'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, RotateCcw, ChevronDown } from 'lucide-react';
import { ACCENT } from './mep-ui';

type UpcomingEvent = { id: number; name: string; date: string; guests: number; status: string };
type Progress = { done: number; total: number };

interface MepTopBarProps {
  events: UpcomingEvent[];
  selectedEventId: number | null;
  onEventChange: (eventId: number) => void;
  progress: Progress;
  /** Bereid maar nog zonder sticker/partij. */
  afTeMaken?: number;
  onReset: () => void | Promise<void>;
  resetting?: boolean;
}

export default function MepTopBar({ events, selectedEventId, onEventChange, progress, afTeMaken = 0, onReset, resetting = false }: MepTopBarProps) {
  const [bevestig, setBevestig] = useState(false);
  const fmt = useMemo(() => new Intl.DateTimeFormat('nl-NL', { day: 'numeric', month: 'short' }), []);

  useEffect(() => {
    if (!bevestig) return;
    const t = window.setTimeout(() => setBevestig(false), 3000);
    return () => window.clearTimeout(t);
  }, [bevestig]);

  const huidig = events.find(e => e.id === selectedEventId) ?? null;
  const { done, total } = progress;
  const pct = total ? done / total : 0;
  const R = 15.5;
  const C = 2 * Math.PI * R;
  const ringColor = total > 0 && done === total ? '#22c55e' : ACCENT;

  const datum = (d: string) => {
    const dt = d ? new Date(`${d}T00:00:00`) : null;
    return dt && !Number.isNaN(dt.getTime()) ? fmt.format(dt) : '';
  };
  const splitNaam = (name: string) => {
    const i = name.indexOf(':');
    if (i > 0 && i < name.length - 1) return { pre: name.slice(0, i + 1), rest: name.slice(i + 1).trim() };
    return { pre: '', rest: name };
  };
  const naam = huidig ? splitNaam(huidig.name) : { pre: '', rest: '' };

  const handleReset = () => {
    if (resetting) return;
    if (!bevestig) { setBevestig(true); return; }
    void onReset();
    setBevestig(false);
  };

  return (
    <header className="mep-balk" style={{ background: 'rgba(18,16,14,.82)', backdropFilter: 'blur(18px)', borderBottom: '1px solid rgba(138,115,71,.13)', zIndex: 6 }}>
      <div className="mep-links">
        <Link href="/" className="mep-terug"><ArrowLeft size={18} aria-hidden="true" />Kantoor</Link>
        <span className="mep-titel">Kookbord</span>
      </div>

      <div style={{ flex: 1, display: 'flex', justifyContent: 'center' }}>
        <div style={{ position: 'relative' }}>
          <div className="mep-ghost" style={{ display: 'flex', alignItems: 'center', gap: 13, height: 46, padding: '0 8px 0 16px', borderRadius: 13, background: 'rgba(34,31,26,.66)', border: '1px solid rgba(138,115,71,.16)', boxShadow: 'inset 0 1px 0 rgba(255,255,255,.03)' }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              {huidig ? (
                <>
                  <span style={{ fontSize: 13, fontWeight: 600, color: '#faefdb', letterSpacing: '.01em' }}>
                    {naam.pre && <span style={{ color: '#918a7e', fontWeight: 500 }}>{naam.pre} </span>}{naam.rest}
                  </span>
                  <span style={{ width: 4, height: 4, borderRadius: 999, background: '#635a4d' }} />
                  <span style={{ fontSize: 13, color: '#c0b8a8', fontWeight: 500 }}>{datum(huidig.date)}</span>
                  <span style={{ width: 4, height: 4, borderRadius: 999, background: '#635a4d' }} />
                  <span style={{ fontSize: 13, color: '#c0b8a8', fontWeight: 500 }}>{huidig.guests} pers</span>
                </>
              ) : (
                <span style={{ fontSize: 13, color: '#918a7e' }}>Geen events</span>
              )}
            </span>
            <span style={{ display: 'flex', width: 30, height: 30, borderRadius: 8, alignItems: 'center', justifyContent: 'center', background: 'rgba(138,115,71,.1)', color: '#a59e91' }}>
              <ChevronDown size={16} color="#a59e91" strokeWidth={2} />
            </span>
          </div>
          <select
            aria-label="Selecteer event"
            value={selectedEventId ?? ''}
            onChange={e => { const v = Number(e.target.value); if (Number.isInteger(v) && v > 0) onEventChange(v); }}
            disabled={events.length === 0}
            style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', opacity: 0, cursor: 'pointer', border: 'none' }}
          >
            {events.length === 0 ? <option value="">Geen events</option> : null}
            {events.map(e => (
              <option key={e.id} value={e.id}>{e.name} — {datum(e.date)} — {e.guests} pers</option>
            ))}
          </select>
        </div>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 14, minWidth: 210, justifyContent: 'flex-end' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 11 }}>
          <svg width="42" height="42" viewBox="0 0 42 42" style={{ transform: 'rotate(-90deg)', flex: '0 0 auto' }}>
            <circle cx="21" cy="21" r={R} fill="none" stroke="rgba(138,115,71,.16)" strokeWidth="4" />
            <circle cx="21" cy="21" r={R} fill="none" stroke={ringColor} strokeWidth="4" strokeLinecap="round" strokeDasharray={C.toFixed(2)} strokeDashoffset={(C * (1 - pct)).toFixed(2)} style={{ transition: 'stroke-dashoffset .45s cubic-bezier(.16,1,.3,1)' }} />
          </svg>
          <div style={{ display: 'flex', flexDirection: 'column', lineHeight: 1.1 }}>
            <span style={{ fontSize: 9, letterSpacing: '.2em', textTransform: 'uppercase', color: '#918a7e', fontWeight: 700 }}>Voortgang</span>
            <span style={{ fontFamily: "var(--font-outfit), sans-serif", fontSize: 15, fontWeight: 700, fontVariantNumeric: 'tabular-nums', color: '#faefdb' }}>{done}/{total} klaar</span>
          </div>
        </div>
        {afTeMaken > 0 ? (
          <span title="Bereid, nog geen sticker" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, height: 30, padding: '0 11px', borderRadius: 999, background: 'rgba(224,180,90,.14)', border: '1px solid rgba(224,180,90,.45)', color: '#eab750', fontSize: 12, fontWeight: 700, whiteSpace: 'nowrap' }}>
            {afTeMaken} af te maken
          </span>
        ) : null}
        <button
          type="button"
          onClick={handleReset}
          disabled={resetting}
          className="mep-ghost"
          style={{ display: 'flex', alignItems: 'center', gap: 7, height: 38, padding: '0 13px', borderRadius: 10, background: bevestig ? 'rgba(239,68,68,.16)' : 'rgba(138,115,71,.07)', border: `1px solid ${bevestig ? 'rgba(239,68,68,.5)' : 'rgba(138,115,71,.16)'}`, color: bevestig ? '#f8a3a3' : '#a59e91', fontSize: 12.5, fontWeight: 600, cursor: 'pointer', opacity: resetting ? 0.6 : 1 }}
        >
          <RotateCcw size={14} color={bevestig ? '#f8a3a3' : '#a59e91'} strokeWidth={2} />
          <span>{resetting ? 'Bezig…' : bevestig ? 'Zeker?' : 'Opnieuw beginnen'}</span>
        </button>
      </div>
    </header>
  );
}
