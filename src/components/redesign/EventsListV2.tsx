'use client';

/* ── /events — lijst-weergave (tabel + kaart-grid) ────────────────────────
   Staat op het werkblad: kop, zoekbalk met statusfilters en de tabel in één
   kaart. De pagina zelf (src/app/events/page.tsx) zet er <Werkblad> omheen.
   Oorspronkelijk uit de Plannen-hub design-zip (plannen-events.jsx), aangesloten op
   echte DbEvent-data. Status-mapping via src/lib/statuses.ts. Marge-bar uit het
   design bewust weggelaten: er is geen kant-en-klare event-marge in de data
   (zou per-event een dure facturen+uren+inkoop-query vereisen) — nep-data zou
   tegen "alles moet kloppen" ingaan. Omzet = guests × ppp (bestaande conventie). */

import { useMemo, useState } from 'react';
import {
  Table2, LayoutGrid,
  MapPin, Calendar, Users, PartyPopper, SearchX, Plus,
} from 'lucide-react';
import type { DbEvent, Offerte } from '@/types';
import { normalizeEventStatus, type EventStatus } from '@/lib/statuses';
import Button from '@/components/Button';
import StatusBadge from '@/components/StatusBadge';
import { WerkbladKop, Werkbalk, FilterChips, Lijst, Leeg } from '@/components/werkblad/Werkblad';
import { formatEurInt } from '@/lib/format';

interface PrepTask { id: number; event_id: number; done: boolean; }

interface Props {
  events: DbEvent[];
  offertes?: Offerte[];
  prepTasks?: PrepTask[];
  onOpen: (ev: DbEvent) => void;
  onNew: () => void;
}

/* Display-status (concept/optie/bevestigd/afgerond/geannuleerd). DB-status
   (pending/optie/confirmed/in_progress/completed/cancelled) wordt hierop gemapt
   via normalizeEventStatus. Kleuren alleen uit het thema. */
type DisplayStatus = 'concept' | 'optie' | 'bevestigd' | 'afgerond' | 'geannuleerd';

const STATUS_META: Record<DisplayStatus, { label: string; stip: string }> = {
  concept:     { label: 'Concept',     stip: 'var(--muted)' },
  optie:       { label: 'Optie',       stip: 'var(--status-info-text)' },
  bevestigd:   { label: 'Bevestigd',   stip: 'var(--status-success-text)' },
  afgerond:    { label: 'Afgerond',    stip: 'var(--purple)' },
  geannuleerd: { label: 'Geannuleerd', stip: 'var(--status-danger-text)' },
};

function toDisplayStatus(dbStatus: string | null | undefined): DisplayStatus {
  const n: EventStatus | null = normalizeEventStatus(dbStatus);
  switch (n) {
    case 'pending': return 'concept';
    case 'optie': return 'optie';
    case 'confirmed': return 'bevestigd';
    case 'in_progress': return 'bevestigd';
    case 'completed': return 'afgerond';
    case 'cancelled': return 'geannuleerd';
    default: return 'concept';
  }
}

const MND = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
function fmtDatum(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso + 'T00:00:00');
  if (isNaN(d.getTime())) return '—';
  return d.getDate() + ' ' + MND[d.getMonth()];
}
function eventOmzet(ev: DbEvent): number {
  return (ev.guests || 0) * ((ev as { ppp?: number }).ppp || 0);
}

/* StatusBadge komt uit de gedeelde component (src/components/StatusBadge.tsx).
   STATUS_META is er alleen voor het bolletje in de filters en de streep boven
   een kaart (CardGridView). */

interface Row {
  ev: DbEvent;
  id: string;
  naam: string;
  klant: string;
  datum: string;
  tijd: string;
  gasten: number;
  locatie: string;
  omzet: number;
  status: DisplayStatus;
}

const STATUSES: DisplayStatus[] = ['concept', 'optie', 'bevestigd', 'afgerond', 'geannuleerd'];

export default function EventsListV2({ events, onOpen, onNew }: Props) {
  const [q, setQ] = useState('');
  const [statusFilter, setStatusFilter] = useState<'alle' | DisplayStatus>('alle');
  const [viewMode, setViewMode] = useState<'tabel' | 'grid'>('tabel');

  const allRows: Row[] = useMemo(() => events.map((ev) => ({
    ev,
    id: String(ev.id),
    naam: ev.name || 'Naamloos event',
    klant: (ev as { client_naam?: string }).client_naam || '—',
    datum: ev.date || '',
    tijd: (ev as { tijd?: string }).tijd || '',
    gasten: ev.guests || 0,
    locatie: ev.location || '—',
    omzet: eventOmzet(ev),
    status: toDisplayStatus(ev.status),
  })), [events]);

  const ql = q.trim().toLowerCase();
  const rows = allRows.filter((r) =>
    (statusFilter === 'alle' || r.status === statusFilter) &&
    (ql === '' || r.naam.toLowerCase().includes(ql) || r.klant.toLowerCase().includes(ql) || r.locatie.toLowerCase().includes(ql) || r.id.toLowerCase().includes(ql))
  );
  const telling = (s: DisplayStatus) => allRows.filter((r) => r.status === s).length;

  const isEmpty = events.length === 0;
  const nieuwKnop = <Button icon={<Plus size={14} />} onClick={onNew}>Nieuw event</Button>;

  return (
    <>
      <WerkbladKop
        titel="Events"
        aantal={rows.length !== events.length ? `${rows.length} van ${events.length}` : events.length}
        actie={nieuwKnop}
        uitleg={{
          intro: 'Alle events op een rij, van aanvraag tot afgerond.',
          punten: [
            { lead: 'Nieuw event', text: 'maakt een leeg event en opent meteen de eventpagina, waar je alles invult.' },
            { lead: 'Klik op een event', text: 'voor klantgesprek, voorbereiding, HACCP, service en terugblik.' },
            { lead: 'De kleuren', text: 'laten zien welke events bevestigd zijn en welke nog wachten.' },
          ],
        }}
      />

      {isEmpty ? (
        <Lijst>
          <Leeg icoon={<PartyPopper size={20} />} titel="Nog geen events" tekst="Een event komt er vanzelf bij als een klant een offerte accepteert. Je kunt er ook zelf een maken." actie={nieuwKnop} />
        </Lijst>
      ) : (
        <>
          <Werkbalk
            zoek={q}
            onZoek={setQ}
            zoekTekst="Zoek op event, klant of locatie"
            rechts={
              <div role="group" aria-label="Weergave" style={{ display: 'inline-flex', padding: 3, gap: 2, borderRadius: 12, background: 'var(--card-solid)', border: '1px solid var(--border)' }}>
                {([['tabel', Table2], ['grid', LayoutGrid]] as const).map(([m, IconC]) => (
                  <button key={m} type="button" onClick={() => setViewMode(m)} aria-label={m === 'tabel' ? 'Tabelweergave' : 'Kaartweergave'} aria-pressed={viewMode === m}
                    style={{ minHeight: 34, minWidth: 36, border: 'none', borderRadius: 9, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', background: viewMode === m ? 'var(--brand-tint)' : 'transparent', color: viewMode === m ? 'var(--brand)' : 'var(--muted)' }}>
                    <IconC size={16} />
                  </button>
                ))}
              </div>
            }
          >
            <FilterChips<'alle' | DisplayStatus>
              label="Status"
              actief={statusFilter}
              onKies={setStatusFilter}
              opties={[
                { id: 'alle' as const, label: 'Alle', aantal: allRows.length },
                ...STATUSES.map((s) => ({ id: s, label: STATUS_META[s].label, aantal: telling(s), stip: STATUS_META[s].stip })),
              ]}
            />
          </Werkbalk>

          {rows.length === 0 ? (
            <Lijst>
              <Leeg icoon={<SearchX size={20} />} titel="Geen events gevonden" tekst="Pas je zoekwoord of het filter aan." />
            </Lijst>
          ) : viewMode === 'tabel' ? (
            <TableView rows={rows} onOpen={(r) => onOpen(r.ev)} />
          ) : (
            <CardGridView rows={rows} onOpen={(r) => onOpen(r.ev)} />
          )}
        </>
      )}
    </>
  );
}

function TableView({ rows, onOpen }: { rows: Row[]; onOpen: (r: Row) => void }) {
  const cols = '76px 1fr 130px 70px 110px 132px';
  return (
    <div className="wb-lijst" style={{ overflowX: 'auto', overflowY: 'hidden' }}>
      {/* Op de telefoon houdt de tabel zijn kolommen; je schuift hem opzij. */}
      <div style={{ minWidth: 720 }}>
      <div style={{ display: 'grid', gridTemplateColumns: cols, gap: 12, padding: '12px 18px', borderBottom: '1px solid var(--border)', alignItems: 'center', fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.08em', color: 'var(--muted)' }}>
        <span>Datum</span><span>Event</span><span>Locatie</span>
        <span style={{ textAlign: 'right' }}>Gasten</span><span style={{ textAlign: 'right' }}>Omzet</span><span>Status</span>
      </div>
      {rows.map((r, i) => {
        return (
          /* Was een kale div met een klik-handler: geen href, geen rol, geen
             tabindex. Niet te bereiken met het toetsenbord en niet met cmd-klik
             in een nieuw tabblad te openen. Nu een echte link. */
          <a
            key={r.id}
            href={`/events/${r.id}/hub`}
            onClick={(e) => {
              /* Cmd/ctrl/middenklik en "openen in nieuw tabblad" met rust laten;
                 de rest via de router zodat de app niet herlaadt. */
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
              e.preventDefault();
              onOpen(r);
            }}
            style={{ display: 'grid', gridTemplateColumns: cols, gap: 12, padding: '13px 18px', alignItems: 'center', cursor: 'pointer', fontSize: 13.5, borderBottom: i < rows.length - 1 ? '1px solid var(--border)' : 'none', textDecoration: 'none', color: 'inherit' }}>
            <span className="mono" style={{ color: 'var(--muted-light, var(--text))' }}>{fmtDatum(r.datum)}</span>
            <span style={{ minWidth: 0 }}>
              <div style={{ fontWeight: 700, fontSize: 14, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: 'var(--text)' }}>{r.naam}</div>
              <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>{r.klant}</div>
            </span>
            <span style={{ color: 'var(--muted-light, var(--text))', display: 'inline-flex', alignItems: 'center', gap: 5, overflow: 'hidden' }}><MapPin size={13} color="var(--muted)" />{r.locatie}</span>
            <span className="mono" style={{ textAlign: 'right', color: 'var(--muted-light, var(--text))' }}>{r.gasten}</span>
            <span className="mono" style={{ textAlign: 'right', fontWeight: 600, color: 'var(--text)' }}>{formatEurInt(r.omzet)}</span>
            <span><StatusBadge status={r.status} size="sm" /></span>
          </a>
        );
      })}
      </div>
    </div>
  );
}

function CardGridView({ rows, onOpen }: { rows: Row[]; onOpen: (r: Row) => void }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 14 }}>
      {rows.map((r) => {
        const s = STATUS_META[r.status];
        return (
          <button key={r.id} type="button" onClick={() => onOpen(r)} className="vd-blok"
            style={{ padding: 0, overflow: 'hidden', textAlign: 'left', cursor: 'pointer', display: 'flex', flexDirection: 'column', font: 'inherit' }}>
            <div style={{ height: 4, background: s.stip }} />
            <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 700, fontSize: 16, color: 'var(--text)' }}>{r.naam}</div>
                  <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 2 }}>{r.klant}</div>
                </div>
                <StatusBadge status={r.status} size="sm" />
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px 16px', fontSize: 12.5, color: 'var(--muted-light, var(--text))' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}><Calendar size={13} color="var(--muted)" />{fmtDatum(r.datum)}{r.tijd ? ' · ' + r.tijd : ''}</span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}><Users size={13} color="var(--muted)" />{r.gasten}p</span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}><MapPin size={13} color="var(--muted)" />{r.locatie}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', paddingTop: 12, borderTop: '1px solid var(--border)' }}>
                <span className="mono" style={{ fontSize: 16, fontWeight: 600, color: 'var(--text)' }}>{formatEurInt(r.omzet)}</span>
              </div>
            </div>
          </button>
        );
      })}
    </div>
  );
}
