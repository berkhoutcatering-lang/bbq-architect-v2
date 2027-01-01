'use client';

import { useState, type FormEvent } from 'react';
import { Plus, ShieldCheck } from 'lucide-react';

import { CHECK_TYPES, type HaccpLogEntry } from '@/app/haccp/_data';
import { bewaarMeting } from '@/lib/haccp/klusMetingen';
import { entryVan, type HaccpMeting } from '@/lib/haccp/metingen';

interface Props {
  /** Oudste eerst; undefined = nog aan het laden, null = laden is niet gelukt. */
  metingen: HaccpMeting[] | null | undefined;
  klusDag?: string;
}

const KLEUR: Record<HaccpLogEntry['status'], string> = { ok: 'var(--green)', afwijking: 'var(--amber)', genoteerd: 'var(--muted)' };

/** De zin die er staat als er geen metingen te tonen zijn, anders niets. */
function legeZin(metingen: Props['metingen']): string | null {
  if (metingen === undefined) return 'Metingen laden…';
  if (metingen === null) return 'De metingen zijn niet geladen.';
  return metingen.length === 0 ? 'Er is voor deze klus nog niets gemeten.' : null;
}

const nieuwste = (metingen: Props['metingen'], aantal: number) => (metingen ?? []).slice(-aantal).reverse();

/** "HACCP · laatste metingen" onder Uitvoering & nazorg. */
export function LaatsteMetingen({ metingen, klusDag }: Props) {
  const leeg = legeZin(metingen);
  if (leeg) return <div style={{ fontSize: 12, color: 'var(--muted)', lineHeight: 1.5 }}>{leeg}</div>;
  const meer = (metingen?.length ?? 0) - 6;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
      {nieuwste(metingen, 6).map((m) => {
        const { val, status } = entryVan(m, klusDag);
        return (
          <div key={m.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, padding: '8px 12px', background: 'rgba(255,255,255,.02)', borderRadius: 8, border: '1px solid var(--border)' }}>
            <span style={{ fontSize: 13, fontWeight: 500, minWidth: 0, overflowWrap: 'anywhere' }}>{m.wat || 'Meting'}</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ fontSize: 11, fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>{val}</span>
              <span role="img" aria-label={status} title={status} style={{ width: 8, height: 8, borderRadius: '50%', background: KLEUR[status], flexShrink: 0 }} />
            </div>
          </div>
        );
      })}
      {meer > 0 && <div style={{ fontSize: 11, color: 'var(--muted)', paddingTop: 4 }}>+ {meer} meer</div>}
    </div>
  );
}

const veld = { padding: '6px 10px', borderRadius: 6, border: '1px solid var(--card-solid)', background: 'var(--color-bg-deep)', color: 'var(--text)', fontSize: 12, outline: 'none', minWidth: 0, minHeight: 38 };

/** Snelle temperatuurmeting bij deze klus. Staat pas in de lijst als de server hem bewaard heeft. */
export function EventHaccpCard({ eventId, metingen, klusDag, onGemeten }: Props & { eventId: number; onGemeten: (m: HaccpMeting) => void }) {
  const [wat, setWat] = useState('');
  const [soort, setSoort] = useState('kern');
  const [temp, setTemp] = useState('');
  const [bezig, setBezig] = useState(false);
  const [fout, setFout] = useState('');
  const leeg = legeZin(metingen);

  async function log(e: FormEvent) {
    e.preventDefault();
    if (bezig) return;
    setBezig(true);
    setFout('');
    try {
      onGemeten(await bewaarMeting({ eventId, wat: wat.trim(), temp: Number(temp), soort }));
      setWat('');
      setTemp('');
    } catch {
      setFout('Niet opgeslagen. Probeer het opnieuw.');
    } finally {
      setBezig(false);
    }
  }

  return (
    <div className="metal">
      <div className="metal-head" style={{ padding: '12px 16px' }}>
        <div className="hstack"><ShieldCheck size={14} color="var(--brand-gold)" /><span style={{ fontSize: 13, fontWeight: 600 }}>HACCP log</span>{!leeg && <span style={{ fontSize: 11, color: 'var(--muted)' }}>· {metingen?.length}</span>}</div>
      </div>
      <div style={{ padding: 12 }}>
        <form onSubmit={log} style={{ display: 'grid', gridTemplateColumns: '1fr 80px auto', gap: 6, marginBottom: 10 }}>
          <input value={wat} onChange={e => setWat(e.target.value)} placeholder="bv. kippendij" aria-label="Wat meet je?" maxLength={200} style={{ ...veld, gridColumn: '1 / -1' }} />
          <select value={soort} onChange={e => setSoort(e.target.value)} aria-label="Soort meting" style={veld}>
            {Object.entries(CHECK_TYPES).map(([id, t]) => <option key={id} value={id}>{t.label}</option>)}
          </select>
          <input type="number" step="0.1" min={-30} max={200} value={temp} onChange={e => setTemp(e.target.value)} placeholder="°C" aria-label="Temperatuur in graden" style={veld} />
          <button type="submit" className="btn btn-primary btn-sm" disabled={bezig || !temp || !wat.trim()}><Plus size={11} />Log</button>
        </form>
        {fout && <div role="alert" style={{ padding: '0 4px 8px', fontSize: 12, color: 'var(--red)' }}>{fout}</div>}
        {leeg ? (
          <div style={{ padding: '8px 4px', fontSize: 11, color: 'var(--muted)' }}>{leeg}</div>
        ) : nieuwste(metingen, 10).map((m) => {
          const { val, status } = entryVan(m, klusDag);
          return (
            <div key={m.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, padding: '5px 4px', fontSize: 11, borderBottom: '1px solid rgba(130,130,130,.08)' }}>
              <span style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>{m.wat}</span>
              <span title={status} style={{ fontWeight: 700, color: KLEUR[status], fontVariantNumeric: 'tabular-nums' }}>{val}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
