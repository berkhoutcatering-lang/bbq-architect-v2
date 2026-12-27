'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Sparkles, Check, AlertCircle, FileText, Calendar,
  Loader2, ShieldCheck, Download, Mail, Settings, Archive, Plus, Link2, Receipt, RefreshCw,
} from 'lucide-react';
import { pakketPeriode } from '@/lib/boekhouderPakket';
import { NAKIJK_SCHERM } from '@/lib/kantoor/cijfers/btw';
import { RGS_CATERING_CATEGORIES, RGS_BY_CODE } from '@/lib/rgsCategories';
import Button from '@/components/Button';
import { Werkblad, WerkbladKop, Tafel, Cijfers, Cijfer, Tabs, Werkbalk, FilterChips, Lijst, Leeg, Melding } from '@/components/werkblad/Werkblad';
import './boekhouder.css';
import BonAddSheet from './_components/BonAddSheet';
import AfsluitenTab from './_components/AfsluitenTab';
import MaandstaatTab from './_components/MaandstaatTab';
import { useToast } from '@/components/Toast';
import { getSignedUrlAction } from '@/app/archief/actions';

/**
 * /geld/boekhouder — Boekhouder-pakket UI
 * ────────────────────────────────────────
 * Pillar #1 (RGS-native) · #2 (catering-context) · #3 (twijfel-stapel) · #4 (maandpakket).
 *
 * 4 tabs:
 *   1. Bonnen-stapel   — inkoop-bonnen + AI-suggestie + 1-tap accept
 *   2. Verkoop          — verkoop-facturen + RGS-code per factuur
 *   3. Pakket          — genereer maand-PDF + CSV + email naar boekhouder
 *   4. Twijfel         — filtered queue van flagged items
 */

type Tab = 'stapel' | 'verkoop' | 'omzet' | 'pakket' | 'afsluiten' | 'twijfel' | 'archief';
type StatusFilter = 'alle' | 'pending' | 'auto' | 'twijfel';

interface Row {
  id: number;
  datum: string | null;
  totaal_bedrag: number | null;
  netto_bedrag: number | null;
  btw_laag_bedrag: number | null;
  btw_hoog_bedrag: number | null;
  notities: string | null;
  categorie: string | null;
  event_id: number | null;
  image_url: string | null;
  file_path: string | null;
  winkel: string | null;
  /** gekoppelde kaart, anders de naam zoals de scanner 'm van de factuur las */
  leverancier_naam: string | null;
  leverancier_gekoppeld: boolean;
  heeft_bestand: boolean;
  rgs_code: string | null;
  rgs_category_label: string | null;
  rgs_kind: string | null;
  rgs_btw_default: string | null;
  rgs_hint: string | null;
  ai_classify_status: string | null;
  ai_classify_confidence: number | null;
  ai_classify_reasoning: string | null;
  classified_at: string | null;
  locked_at: string | null;
  voorbelasting_bevestigd: boolean;
  leverancier: { id: number; naam: string; type: string } | null;
  event: { id: number; name: string; date: string; guests: number } | null;
}

type PatchAction = 'accept' | 'mark_twijfel' | 'set_category' | 'link_leverancier';

interface Telling {
  filter: StatusFilter;
  sleutel: string;
  counts: Counts;
}

interface Counts {
  total: number;
  pending: number;
  auto_accepted: number;
  manual: number;
  twijfel: number;
  verified: number;
  locked: number;
}

function fmtEur(n: number | null | undefined): string {
  const v = Number(n) || 0;
  return v.toLocaleString('nl-NL', { style: 'currency', currency: 'EUR', minimumFractionDigits: 2 });
}

function fmtDate(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso.length === 10 ? iso + 'T00:00:00' : iso);
  if (isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', year: 'numeric' });
}

function defaultMonth(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export default function BoekhouderPage() {
  const toast = useToast();
  const [tab, setTab] = useState<Tab>('stapel');
  // ?tab=twijfel (vanuit de werkbank in het Bonnenkistje) opent direct de twijfel-stapel
  useEffect(function () {
    const t = new URLSearchParams(window.location.search).get('tab');
    if (t === 'twijfel' || t === 'verkoop' || t === 'omzet' || t === 'pakket' || t === 'afsluiten' || t === 'archief') setTab(t as Tab);
  }, []);
  const [month, setMonth] = useState<string>(defaultMonth());
  /* rangeMode 'last3' (default) toont 3 maanden zodat een bon van vorige maand
     niet "verdwijnt" zodra Sam de nieuwe maand in gaat. Sam kan switchen naar
     'month' voor specifieke maand-classificatie (BTW-aangifte einde kwartaal). */
  const [rangeMode, setRangeMode] = useState<'last3' | 'month'>('last3');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('alle');
  const [rows, setRows] = useState<Row[]>([]);
  const [counts, setCounts] = useState<Counts | null>(null);
  /* De server telt binnen het gekozen filter. Voor de cijfers bovenaan
     onthouden we daarom bij welke periode en welk filter een telling hoort
     (telling), en de laatste telling over de hele periode (periode). */
  const [telling, setTelling] = useState<Telling | null>(null);
  const [periode, setPeriode] = useState<Telling | null>(null);
  const [loading, setLoading] = useState(true);
  const [classifying, setClassifying] = useState(false);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [migrationMissing, setMigrationMissing] = useState(false);
  const [bonAddOpen, setBonAddOpen] = useState(false);

  const fetchBonnen = useCallback(async function () {
    setLoading(true);
    try {
      const filterParam = rangeMode === 'last3' ? 'range=last3' : `month=${month}`;
      const r = await fetch(
        `/api/boekhouder/bonnen?${filterParam}&status=${statusFilter}`,
        { credentials: 'include' }
      );
      if (r.status === 503) {
        setMigrationMissing(true);
        setRows([]); setCounts(null); setTelling(null); setPeriode(null);
        return;
      }
      setMigrationMissing(false);
      if (!r.ok) { setRows([]); setCounts(null); setTelling(null); setPeriode(null); return; }
      const j = await r.json();
      setRows(j.rows || []);
      setCounts(j.counts || null);
      const t: Telling | null = j.counts
        ? { filter: statusFilter, sleutel: rangeMode === 'last3' ? 'last3' : month, counts: j.counts }
        : null;
      setTelling(t);
      if (statusFilter === 'alle') setPeriode(t);
    } catch {
      setRows([]); setCounts(null); setTelling(null); setPeriode(null);
    } finally { setLoading(false); }
  }, [month, statusFilter, rangeMode]);

  useEffect(function () { fetchBonnen(); }, [fetchBonnen]);

  /** Opnieuw laden na een wijziging. Staat er een filter aan, dan klopt de
      telling over de hele periode niet meer: die tonen we pas weer als hij
      opnieuw is opgehaald (filter Alle). */
  async function herlaad() {
    if (statusFilter !== 'alle') setPeriode(null);
    await fetchBonnen();
  }

  const pendingIds = useMemo(function () {
    return rows
      .filter(r => !r.voorbelasting_bevestigd && (!r.ai_classify_status || r.ai_classify_status === 'pending'))
      .map(r => r.id);
  }, [rows]);

  async function classifyPending() {
    if (pendingIds.length === 0) return;
    setClassifying(true);
    try {
      // Per batch van 20
      const batches: number[][] = [];
      for (let i = 0; i < pendingIds.length; i += 20) batches.push(pendingIds.slice(i, i + 20));
      for (const batch of batches) {
        await fetch('/api/boekhouder/classify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ bon_ids: batch }),
        });
      }
      await herlaad();
    } finally {
      setClassifying(false);
    }
  }

  async function patchBon(id: number, action: PatchAction, extra: Record<string, unknown> = {}) {
    const r = await fetch('/api/boekhouder/bonnen', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ id, action, ...extra }),
    });
    if (!r.ok) {
      const j = await r.json().catch(() => ({}));
      toast(j.error || 'Bijwerken mislukt', 'error');
    } else if (action === 'link_leverancier') {
      const j = await r.json().catch(() => ({}));
      toast(j.created ? 'Leverancierskaart aangemaakt en gekoppeld' : 'Gekoppeld aan bestaande leverancier', 'success');
    } else if ((await r.json().catch(() => ({}))).opnieuw_nakijken) {
      toast('De btw van deze bon telt niet meer mee. Kijk hem opnieuw na bij Bonnen nakijken.', 'info');
    }
    await herlaad();
  }

  /** Eén bon opnieuw door de AI halen — bv. nadat de leverancier gekoppeld is. */
  async function reclassifyOne(id: number) {
    const r = await fetch('/api/boekhouder/classify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ bon_ids: [id] }),
    });
    if (!r.ok) {
      const j = await r.json().catch(() => ({}));
      toast(j.error || 'Classificeren mislukt', 'error');
    }
    await herlaad();
  }

  /** Open de opgeslagen factuur (PDF/foto) in een nieuw tabblad via een tijdelijke link. */
  async function openBonFile(id: number) {
    const res = await getSignedUrlAction({ bonId: id });
    if (!res.ok) { toast(res.error || 'Bestand niet gevonden', 'error'); return; }
    window.open(res.url, '_blank', 'noopener');
  }

  const twijfelRows = useMemo(function () {
    return rows.filter(r => r.ai_classify_status === 'twijfel');
  }, [rows]);

  const visibleRows = tab === 'twijfel' ? twijfelRows : rows;

  /* Cijfers over de hele periode. Onder een filter komen ze uit de laatste
     telling zonder filter; is die er niet (meer), dan een streepje in plaats
     van een getal dat niet klopt. */
  const periodeSleutel = rangeMode === 'last3' ? 'last3' : month;
  const live = telling && telling.sleutel === periodeSleutel && telling.filter === statusFilter ? telling.counts : null;
  const heel = statusFilter === 'alle' ? live : (periode && periode.sleutel === periodeSleutel ? periode.counts : null);
  const teDoen = (statusFilter === 'pending' ? live?.pending : undefined) ?? heel?.pending ?? null;
  const twijfelAantal = (statusFilter === 'twijfel' ? live?.twijfel : undefined) ?? heel?.twijfel ?? null;
  const autoAantal = (statusFilter === 'auto' ? live?.total : undefined) ?? (heel ? heel.auto_accepted + heel.verified : null);
  const totaal = heel?.total ?? null;
  const vergrendeld = heel?.locked ?? null;

  const periodeTekst = rangeMode === 'last3'
    ? 'de laatste drie maanden'
    : month
      ? new Date(month + '-01T00:00:00').toLocaleDateString('nl-NL', { year: 'numeric', month: 'long' })
      : 'de gekozen maand';

  function kiesTab(t: Tab) {
    /* De twijfel-stapel is een deel van de geladen bonnen: stond er nog een
       ander filter aan, dan bleef hij leeg terwijl er wel twijfels waren. */
    if (t === 'twijfel' && statusFilter !== 'alle' && statusFilter !== 'twijfel') setStatusFilter('alle');
    /* Het pakket telt en vergrendelt over alle bonnen van de maand. Met een
       filter aan leek "Vergrendel" vrij terwijl er nog bonnen wachtten. */
    if (t === 'pakket' && statusFilter !== 'alle') setStatusFilter('alle');
    setTab(t);
  }

  function toonTeDoen() {
    const staatAan = tab === 'stapel' && statusFilter === 'pending';
    setTab('stapel');
    setStatusFilter(staatAan ? 'alle' : 'pending');
  }

  const nTeDoen = pendingIds.length;
  const bonKnop = (stil: boolean) => (
    <Button
      variant={stil ? 'ghost' : 'brand'}
      icon={<Plus size={14} />}
      onClick={() => setBonAddOpen(true)}
      title="Bon of factuur toevoegen met AI-extract + voorraad-suggestie"
    >
      Bon toevoegen
    </Button>
  );

  return (
    <Werkblad>
      <WerkbladKop
        titel="Boekhouder"
        zin={`Cijfers over ${periodeTekst}`}
        actie={nTeDoen > 0 ? (
          <Button icon={<Sparkles size={14} />} loading={classifying} onClick={classifyPending}>
            {classifying ? `AI classificeert ${nTeDoen}…` : `Classificeer ${nTeDoen} ${nTeDoen === 1 ? 'bon' : 'bonnen'}`}
          </Button>
        ) : bonKnop(false)}
        acties={
          <>
            {nTeDoen > 0 && bonKnop(true)}
            {/* Periode: 'last3' (standaard, vangt bonnen van vorige maand op)
                of 'month' (precieze maand voor de btw-aangifte) */}
            <FilterChips
              label="Periode-selectie"
              actief={rangeMode}
              onKies={(id) => setRangeMode(id)}
              opties={[
                { id: 'last3', label: 'Laatste 3 mnd' },
                { id: 'month', label: 'Maand' },
              ]}
            />
            {rangeMode === 'month' && (
              <input
                type="month"
                className="bk-maand"
                value={month}
                onChange={e => setMonth(e.target.value)}
                aria-label="Specifieke maand"
              />
            )}
          </>
        }
        uitleg={{
          intro: 'Hier krijgt elke bon en factuur een categorie en maak je het pakket voor je boekhouder.',
          punten: [
            { lead: 'Classificeer', text: 'laat de AI een categorie voorstellen. Wat hij niet zeker weet, komt bij Twijfel.' },
            { lead: 'Klik op een bon', text: 'om de categorie te wijzigen, te accepteren of de factuur te openen.' },
            { lead: 'Boekhouderpakket', text: 'vergrendelt de periode en maakt de PDF, CSV en ZIP.' },
          ],
        }}
      />

      {bonAddOpen && (
        <BonAddSheet
          onClose={() => setBonAddOpen(false)}
          onCommitted={() => { herlaad(); }}
        />
      )}

      {/* Migration-missing banner */}
      {migrationMissing && (
        <Melding icoon={<AlertCircle size={18} />}>
          <strong>Migration nog niet gedraaid.</strong> De boekhouder-tabel kolommen bestaan nog niet in de database.
          <br />
          <span style={{ color: 'var(--muted)' }}>
            Run <code>supabase/migrations/20260511130000_boekhouder_pakket.sql</code> via Supabase Studio → SQL Editor, ververs daarna deze pagina.
          </span>
        </Melding>
      )}

      {/* Tafel en cijfers, over de periode in de kop. /geld/boekhouder meldde ooit
          1 bon te classificeren terwijl /archief en het dashboard er 21
          telden: beide klopten, over een andere periode. */}
      <Tafel laden={teDoen === null || twijfelAantal === null} taken={[
        (teDoen ?? 0) > 0 && { titel: `${teDoen} ${teDoen === 1 ? 'bon heeft' : 'bonnen hebben'} nog geen categorie`, sub: 'Laat de AI een voorstel doen met de gouden knop, of kies zelf.', onClick: toonTeDoen, aan: tab === 'stapel' && statusFilter === 'pending' },
        (twijfelAantal ?? 0) > 0 && { titel: `Bij ${twijfelAantal} ${twijfelAantal === 1 ? 'bon' : 'bonnen'} twijfelt de AI`, sub: 'Kies jij de categorie?', onClick: () => kiesTab(tab === 'twijfel' ? 'stapel' : 'twijfel'), aan: tab === 'twijfel' },
      ]} />
      <Cijfers>
        <Cijfer kop="Totaal" waarde={totaal} sub="bonnen in deze periode" />
        <Cijfer kop="Vergrendeld" waarde={vergrendeld} sub="vast in een pakket" />
      </Cijfers>

      <Tabs
        label="Onderdelen van Boekhouder"
        actief={tab}
        onKies={kiesTab}
        opties={[
          { id: 'stapel', label: 'Inkoopbonnen', aantal: totaal },
          { id: 'verkoop', label: 'Verkoopfacturen' },
          { id: 'omzet', label: 'Winkelomzet' },
          { id: 'pakket', label: 'Boekhouderpakket' },
          { id: 'afsluiten', label: 'Afsluiten & aangifte' },
          { id: 'twijfel', label: 'Twijfel', aantal: twijfelAantal, let: true },
          { id: 'archief', label: 'Archief' },
        ]}
      />

      {/* TAB CONTENT */}
      {tab === 'archief' ? (
        <ArchiefTab />
      ) : tab === 'afsluiten' ? (
        <AfsluitenTab />
      ) : tab === 'omzet' ? (
        <MaandstaatTab />
      ) : tab === 'verkoop' ? (
        <VerkoopTab month={month} rangeMode={rangeMode} />
      ) : tab === 'pakket' ? (
        <PakketTab month={month} kiesMaand={setMonth} />
      ) : (
        <>
          {tab === 'stapel' && (
            <Werkbalk>
              <FilterChips
                label="Status van de bon"
                actief={statusFilter}
                onKies={(id) => setStatusFilter(id)}
                opties={[
                  { id: 'alle', label: 'Alle', aantal: totaal },
                  { id: 'pending', label: 'Wachtend', aantal: teDoen },
                  { id: 'auto', label: 'Auto en gecontroleerd', aantal: autoAantal },
                  { id: 'twijfel', label: 'Twijfel', aantal: twijfelAantal },
                ]}
              />
            </Werkbalk>
          )}

          {loading ? (
            <Lijst><Leeg titel="Bonnen laden…" /></Lijst>
          ) : visibleRows.length === 0 ? (
            <Lijst>
              {tab === 'twijfel' ? (
                <Leeg icoon={<Check size={20} />} titel="Geen twijfels" tekst={`Er staat niets bij Twijfel over ${periodeTekst}.`} />
              ) : (
                <Leeg
                  icoon={<Receipt size={20} />}
                  titel="Geen bonnen"
                  tekst={rangeMode === 'last3' ? 'Geen bonnen in de laatste drie maanden voor dit filter.' : 'Geen bonnen voor deze maand en dit filter.'}
                />
              )}
            </Lijst>
          ) : (
            <div className="wb-lijst bk-tabel">
              <ul className="bh-rows">
                {visibleRows.map(r => (
                  <BonRow key={r.id} row={r} expanded={selectedId === r.id} onToggle={() => setSelectedId(selectedId === r.id ? null : r.id)} onPatch={patchBon} onReclassify={reclassifyOne} onOpenFile={openBonFile} />
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </Werkblad>
  );
}

function BonRow({ row, expanded, onToggle, onPatch, onReclassify, onOpenFile }: {
  row: Row;
  expanded: boolean;
  onToggle: () => void;
  onPatch: (id: number, action: PatchAction, extra?: Record<string, unknown>) => Promise<void>;
  onReclassify: (id: number) => Promise<void>;
  onOpenFile: (id: number) => Promise<void>;
}) {
  const status = row.ai_classify_status;
  const conf = row.ai_classify_confidence;
  const cat = row.rgs_code ? RGS_BY_CODE[row.rgs_code] : null;
  const [linking, setLinking] = useState(false);
  return (
    <li className={'bh-row bh-row--' + (status || 'pending')}>
      {/* div i.p.v. button: de koppel-knop in de regel mag niet in een button genest zitten */}
      <div
        className="bh-row__main"
        role="button"
        tabIndex={0}
        onClick={onToggle}
        onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onToggle(); } }}
        aria-expanded={expanded}
      >
        <span className="bh-row__date">{fmtDate(row.datum)}</span>
        <span className="bh-row__leverancier">
          <span className="bh-row__leverancier-naam">{row.leverancier_naam || '(geen leverancier)'}</span>
          {row.leverancier_gekoppeld ? (
            <span className="bh-link bh-link--ok" title="Gekoppeld aan een leverancierskaart"><Check size={10} /> gekoppeld</span>
          ) : row.winkel && !row.locked_at ? (
            <button
              type="button"
              className="bh-link bh-link--todo"
              disabled={linking}
              title={`Maak een leverancierskaart voor "${row.winkel}" aan (of pak de bestaande) en koppel deze bon`}
              onClick={async e => {
                e.stopPropagation();
                setLinking(true);
                try { await onPatch(row.id, 'link_leverancier'); } finally { setLinking(false); }
              }}
            >
              {linking ? <Loader2 size={10} className="bh-spin" /> : <Link2 size={10} />} Koppel leverancier
            </button>
          ) : (
            <span className="bh-link bh-link--none" title="Geen naam op de bon gevonden">niet gekoppeld</span>
          )}
        </span>
        <span className="bh-row__totaal">{fmtEur(row.totaal_bedrag)}</span>
        <span className="bh-row__cat">
          {cat ? (
            <>
              <span className="bh-row__cat-label">{cat.label}</span>
              {conf != null && <ConfidenceBadge confidence={conf} />}
            </>
          ) : (
            <span style={{ color: 'var(--muted)' }}>geen categorie</span>
          )}
        </span>
        {row.event && (
          <span className="bh-row__event" title={`${row.event.name} (${row.event.guests} gasten)`}>
            📅 {row.event.name.substring(0, 20)}
          </span>
        )}
        <StatusBadge status={status} locked={!!row.locked_at} />
      </div>

      {expanded && (
        <div className="bh-row__detail">
          {row.ai_classify_reasoning && (
            <div className="bh-row__reasoning">
              <Sparkles size={12} /> {row.ai_classify_reasoning}
            </div>
          )}
          <div className="bh-row__meta">
            <span>Netto: <strong>{fmtEur(row.netto_bedrag)}</strong></span>
            <span>BTW 9%: <strong>{fmtEur(row.btw_laag_bedrag)}</strong></span>
            <span>BTW 21%: <strong>{fmtEur(row.btw_hoog_bedrag)}</strong></span>
            {row.leverancier?.type && <span>Type: <strong>{row.leverancier.type}</strong></span>}
            {row.leverancier?.id && (
              <Link href={`/leveranciers/${row.leverancier.id}`} style={{ color: 'var(--gold, #eab750)' }}>leverancierskaart ↗</Link>
            )}
          </div>


          <div className="bh-row__cat-picker">
            <label style={{ fontSize: 11, color: 'var(--muted)', marginRight: 6 }}>Categorie wijzigen:</label>
            <select
              value={row.rgs_code || ''}
              onChange={async e => {
                if (!e.target.value) return;
                await onPatch(row.id, 'set_category', { rgs_code: e.target.value });
              }}
              disabled={!!row.locked_at}
              style={{ background: 'var(--card-solid)', color: 'var(--text, #f5f5f5)', border: '1px solid var(--border, color-mix(in srgb, var(--text) 12%, transparent))', borderRadius: 6, padding: '4px 8px', fontSize: 12, minWidth: 280 }}
            >
              <option value="">-- kies categorie --</option>
              {RGS_CATERING_CATEGORIES.filter(c => c.kind === 'kosten' || c.kind === 'investering' || c.kind === 'overig').map(c => (
                <option key={c.code} value={c.code}>
                  {c.label} ({c.code})
                </option>
              ))}
            </select>
          </div>

          {!row.locked_at && (
            <div className="bh-row__actions">
              {row.rgs_code && status !== 'verified' && (
                <Button size="sm" icon={<Check size={12} />} onClick={() => onPatch(row.id, 'accept')}>Accepteer</Button>
              )}
              {status !== 'twijfel' && (
                <Button variant="ghost" size="sm" icon={<AlertCircle size={12} />} onClick={() => onPatch(row.id, 'mark_twijfel')}>Naar twijfel</Button>
              )}
              {status !== 'pending' && status !== null && !row.voorbelasting_bevestigd && (
                <Button variant="ghost" size="sm" icon={<RefreshCw size={12} />} onClick={() => onReclassify(row.id)} title="Laat de AI opnieuw kijken, nu met leverancier en factuurregels">Opnieuw classificeren</Button>
              )}
              {row.heeft_bestand && (
                <Button variant="ghost" size="sm" icon={<FileText size={12} />} onClick={() => onOpenFile(row.id)}>Open factuur</Button>
              )}
            </div>
          )}
          {row.locked_at && (
            <div style={{ color: 'var(--muted)', fontSize: 11, marginTop: 8 }}>
              <ShieldCheck size={11} /> Vergrendeld in maandpakket — read-only voor 7-jaar bewaarplicht
            </div>
          )}
        </div>
      )}
    </li>
  );
}

function ConfidenceBadge({ confidence }: { confidence: number }) {
  const pct = Math.round(confidence * 100);
  const tone = confidence >= 0.85 ? 'ok' : confidence >= 0.6 ? 'warn' : 'bad';
  return <span className={'bh-conf bh-conf--' + tone}>{pct}%</span>;
}

function StatusBadge({ status, locked }: { status: string | null; locked: boolean }) {
  if (locked) return <span className="bh-status bh-status--locked"><ShieldCheck size={10} /> vergrendeld</span>;
  if (status === 'verified') return <span className="bh-status bh-status--ok"><Check size={10} /> verified</span>;
  if (status === 'auto_accepted') return <span className="bh-status bh-status--ok"><Sparkles size={10} /> auto</span>;
  if (status === 'manual') return <span className="bh-status bh-status--ok">handmatig</span>;
  if (status === 'twijfel') return <span className="bh-status bh-status--warn"><AlertCircle size={10} /> twijfel</span>;
  return <span className="bh-status bh-status--neutral">wachtend</span>;
}

type PeriodMode = 'maand' | 'kwartaal' | 'jaar';
interface MargelekSummary {
  alerts_count: number;
  total_impact_eur: number;
  negative_impact_eur: number;
  open_alerts: number;
}

function currentQuarter(monthIso: string): string {
  const [y, m] = monthIso.split('-');
  const q = Math.floor((Number(m) - 1) / 3) + 1;
  return `${y}-Q${q}`;
}

/** Wat er in het pakket komt, zoals de server het straks ook maakt. */
interface Voorbeeld { regels: [string, string][]; nakijken: string[]; blokkade: string | null; btw_open: number }

interface PakketCijfers { bonnen_count: number; facturen_count: number; total_purchases_eur: number; total_sales_eur: number; btw_verschuldigd_eur: number; btw_voorbelasting_eur: number; btw_af_te_dragen_eur: number }
/** Het pakket lag al vast en is van slot gehaald. `mag` is of deze gebruiker het opnieuw mag vastleggen. */
interface AlVastgelegd { tekst: string; toen: PakketCijfers; nu: PakketCijfers; mag: boolean }
const CIJFER_NAMEN: [keyof PakketCijfers, string, (n: number) => string][] = [
  ['bonnen_count', 'Inkoopbonnen', String], ['facturen_count', 'Facturen', String],
  ['total_purchases_eur', 'Totaal inkoop', fmtEur], ['total_sales_eur', 'Totaal verkoop', fmtEur],
  ['btw_verschuldigd_eur', 'Verschuldigde btw', fmtEur], ['btw_voorbelasting_eur', 'Btw terug', fmtEur], ['btw_af_te_dragen_eur', 'Af te dragen btw', fmtEur],
];

/** Vraagt het eerst: opnieuw vastleggen vervangt de cijfers van toen. Zelfde vorm als "Toch vastzetten" bij Afsluiten & aangifte. */
function OpnieuwVastleggen({ vast, bezig, ja, nee }: { vast: AlVastgelegd; bezig: boolean; ja: () => void; nee: () => void }) {
  /* Op de telefoon is elke rij in de hele app een eigen tabel (globals.css). Met vaste breedtes staan de kolommen dan toch recht onder elkaar. */
  const rij = { tableLayout: 'fixed' } as const, eerste = { width: '44%', textAlign: 'left' } as const;
  return (
    <div role="alert" style={{ padding: '12px 16px', borderTop: '1px solid rgba(217,119,6,.3)', background: 'rgba(217,119,6,.06)', fontSize: 12, lineHeight: 1.5 }}>
      <div style={{ fontWeight: 700, marginBottom: 4 }}>{vast.mag ? 'Opnieuw vastleggen?' : 'Dit pakket is van slot'}</div>
      <p style={{ margin: '0 0 8px' }}>{vast.tekst}</p>
      <table style={{ width: '100%', maxWidth: 420, marginBottom: 10, fontVariantNumeric: 'tabular-nums' }}>
        <thead><tr style={{ ...rij, color: 'var(--muted)' }}><td style={eerste} /><th scope="col" style={{ textAlign: 'right', fontWeight: 400 }}>Eerst</th><th scope="col" style={{ textAlign: 'right', fontWeight: 400 }}>Nu</th></tr></thead>
        <tbody>{CIJFER_NAMEN.map(([k, naam, toon]) => (
          <tr key={k} style={{ ...rij, fontWeight: toon(vast.toen[k]) === toon(vast.nu[k]) ? 400 : 700 }}>
            <th scope="row" style={{ ...eerste, fontWeight: 'inherit' }}>{naam}</th>
            <td style={{ textAlign: 'right' }}>{toon(vast.toen[k])}</td>
            <td style={{ textAlign: 'right' }}>{toon(vast.nu[k])}</td>
          </tr>
        ))}</tbody>
      </table>
      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
        <Button size="sm" onClick={nee} disabled={bezig}>{vast.mag ? 'Laat zo staan' : 'Oké'}</Button>
        {vast.mag && <Button variant="ghost" size="sm" onClick={ja} loading={bezig}>Opnieuw vastleggen</Button>}
      </div>
    </div>
  );
}

function PakketTab({ month, kiesMaand }: { month: string; kiesMaand: (m: string) => void }) {
  const [generating, setGenerating] = useState(false);
  const [emailing, setEmailing] = useState(false);
  const [melding, setMelding] = useState<{ periode: string; tekst: string } | null>(null);
  const [gemaakt, setGenerated] = useState<{ periode: string; pdfUrl: string; pdfName: string; csvUrl: string; csvName: string; zipUrl?: string | null; zipName?: string; bonnenCount: number; bonnenWithImage: number; periodLabel: string } | null>(null);
  const [periodMode, setPeriodMode] = useState<PeriodMode>('maand');
  const [zipBuilding, setZipBuilding] = useState(false);
  const [margelek, setMargelek] = useState<MargelekSummary | null>(null);

  // Boekhouder-settings
  const [settings, setSettings] = useState<{ boekhouder_email: string; boekhouder_naam: string; bonnen_retentie_jaar?: number } | null>(null);
  const [emailOverride, setEmailOverride] = useState('');
  const [customMessage, setCustomMessage] = useState('');

  useEffect(function () {
    fetch('/api/boekhouder/settings', { credentials: 'include' })
      .then(r => r.ok ? r.json() : null)
      .then(j => { if (j?.settings) setSettings(j.settings); })
      .catch(() => {});
  }, []);

  // Margelek-data voor huidige maand
  useEffect(function () {
    fetch(`/api/boekhouder/margelek?period=${month}`, { credentials: 'include' })
      .then(r => r.ok ? r.json() : null)
      .then(j => { if (j?.summary) setMargelek(j.summary); })
      .catch(() => {});
  }, [month]);

  function periodBody(): Record<string, unknown> {
    if (periodMode === 'maand') return { month };
    if (periodMode === 'kwartaal') return { quarter: currentQuarter(month) };
    return { year: Number(month.split('-')[0]) };
  }
  /* Een pakket hoort bij één periode. Kies je een andere, dan mag je het oude niet per ongeluk downloaden of mailen. */
  const periode = JSON.stringify(periodBody());
  const generated = gemaakt?.periode === periode ? gemaakt : null;
  const message = melding?.periode === periode ? melding.tekst : null;
  const setMessage = (tekst: string | null) => setMelding(tekst ? { periode, tekst } : null);
  const [gevraagd, setGevraagd] = useState<{ periode: string; vast: AlVastgelegd } | null>(null);
  const vraag = gevraagd?.periode === periode ? gevraagd.vast : null;
  const nietGelukt = (j: { error?: string; al_vastgelegd?: Omit<AlVastgelegd, 'tekst'> }) => {
    if (j.al_vastgelegd) { setGenerated(null); setGevraagd({ periode, vast: { ...j.al_vastgelegd, tekst: j.error ?? '' } }); }
    else setMessage('Fout: ' + (j.error || 'onbekend'));
  };

  const naam = pakketPeriode(periodBody())?.label ?? 'een periode';

  /* De cijfers komen uit het pakket zelf, niet uit de lijst met bonnen: die staat vaak op drie maanden. */
  const [poging, setPoging] = useState(0);
  const [bekeken, setBekeken] = useState<{ periode: string; voorbeeld?: Voorbeeld; fout?: string } | null>(null);
  useEffect(function () {
    let actueel = true;
    fetch(`/api/boekhouder/pakket?${new URLSearchParams(Object.entries(JSON.parse(periode)).map(([k, v]) => [k, String(v)]))}`, { credentials: 'include' })
      .then(r => r.json())
      .then(j => { if (actueel) setBekeken(j.voorbeeld ? { periode, voorbeeld: j.voorbeeld } : { periode, fout: j.error || 'De cijfers zijn niet te lezen.' }); })
      .catch(() => { if (actueel) setBekeken({ periode, fout: 'De cijfers zijn niet te lezen.' }); });
    return () => { actueel = false; };
  }, [periode, poging]);
  const nu = bekeken?.periode === periode ? bekeken : null;
  const voorbeeld = nu?.voorbeeld;
  const tegen = nu?.fout ?? voorbeeld?.blokkade ?? null;
  const canLock = !!voorbeeld && !tegen;

  async function generatePakket(opnieuw = false) {
    setGenerating(true);
    setMessage(null);
    try {
      const r = await fetch('/api/boekhouder/pakket', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ ...periodBody(), ...(opnieuw && { opnieuw_vastleggen: true }) }),
      });
      const j = await r.json();
      if (!r.ok) {
        nietGelukt(j);
      } else {
        setGevraagd(null);
        setGenerated({
          periode,
          pdfUrl: j.pdf_data_url,
          pdfName: j.pdf_filename,
          csvUrl: j.csv_data_url,
          csvName: j.csv_filename,
          bonnenCount: j.bonnen_count,
          bonnenWithImage: j.bonnen_with_image || 0,
          periodLabel: j.period_label || month,
        });
        const inhoud = `${j.bonnen_count} bonnen, ${j.facturen_count} facturen, ${j.kilometers_count} ritten`;
        setMessage(j.opnieuw_vastgelegd
          ? `✓ Het pakket voor ${j.period_label} is opnieuw vastgelegd. De cijfers zijn ${j.gewijzigd ? 'anders dan eerst' : 'hetzelfde gebleven'} (${inhoud}).`
          : !j.regenerated
          ? `✓ Pakket voor ${j.period_label} gemaakt en vergrendeld (${inhoud}).`
          : j.gewijzigd
            ? `Let op: het pakket voor ${j.period_label} was al vastgelegd, en daarna is er nog iets veranderd. In deze bestanden staan de cijfers van nu (${inhoud}).`
            : `✓ Het pakket voor ${j.period_label} was al vastgelegd. Dit zijn dezelfde cijfers (${inhoud}).`);
      }
    } catch (err: any) {
      setMessage('Fout: ' + (err?.message || 'onbekend'));
    } finally { setGenerating(false); }
  }

  async function downloadZip() {
    setZipBuilding(true);
    setMessage(null);
    try {
      const r = await fetch('/api/boekhouder/pakket', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ ...periodBody(), format: 'zip' }),
      });
      const j = await r.json();
      if (!r.ok) {
        nietGelukt(j);
      } else if (j.zip_data_url) {
        download(j.zip_data_url, j.zip_filename || 'boekhouding.zip');
        setMessage(`✓ ZIP van ${j.period_label} gedownload (${j.bonnen_count} bonnen, ${j.bonnen_with_image} met foto).`);
      }
    } catch (err: any) {
      setMessage('Fout: ' + (err?.message || 'onbekend'));
    } finally { setZipBuilding(false); }
  }

  function download(url: string, name: string) {
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
  }

  async function emailToBoekhouder() {
    setEmailing(true);
    setMessage(null);
    try {
      const r = await fetch('/api/boekhouder/pakket/email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          ...periodBody(),
          to: emailOverride.trim() || undefined,
          message: customMessage.trim() || undefined,
        }),
      });
      const j = await r.json();
      if (!r.ok) setMessage('Fout: ' + (j.error || 'onbekend'));
      else setMessage(`✓ Pakket voor ${j.period_label} verstuurd naar ${j.sent_to} (${j.bonnen_count} bonnen, ${j.facturen_count} facturen)${j.vastgelegd ? '' : '. Het archief kon dat niet onthouden, dus noteer het zelf'}`);
    } catch (err: any) {
      setMessage('Fout: ' + (err?.message || 'onbekend'));
    } finally { setEmailing(false); }
  }

  const recipientEmail = emailOverride.trim() || settings?.boekhouder_email || '';

  return (
    <div className="bh-pakket">
      <section className="bh-pakket__card">
        <header>
          <h2><Calendar size={16} /> Pakket voor {naam}</h2>
          <p>Eén klik → PDF + CSV + ZIP klaar voor je boekhouder. Vergrendelt de periode voor 7-jaar bewaarplicht.</p>
        </header>

        {/* Period-mode toggle */}
        <div className="bh-pakket__periode">
          <FilterChips
            label="Periode van het pakket"
            actief={periodMode}
            onKies={(id) => setPeriodMode(id)}
            opties={[
              { id: 'maand', label: 'Maand' },
              { id: 'kwartaal', label: 'Kwartaal' },
              { id: 'jaar', label: 'Heel jaar' },
            ]}
          />
          <input type="month" className="bk-maand" value={month} onChange={e => { if (e.target.value) kiesMaand(e.target.value); }} aria-label="Maand van het pakket" />
        </div>

        <ul className="bh-pakket__contents">
          <li>✓ <strong>BTW-aangifte-PDF</strong> met rubrieken 1a, 1b, 5a en 5b, dezelfde bedragen als bij Afsluiten &amp; aangifte</li>
          <li>✓ <strong>Alle verkoop</strong>: facturen, kassa en webshop</li>
          <li>✓ <strong>BTW-uitsplitsing per RGS</strong> + investeringen (KIA-vraag) {'>'} €450</li>
          <li>✓ <strong>CSV met RGS-codes</strong> — direct import in Twinfield, Exact, SnelStart, AFAS</li>
          <li>✓ <strong>Alle inkoopbonnen</strong> per kostensoort (RGS) + kilometeraftrek</li>
          <li>✓ <strong>ZIP-archief</strong> met alles in één bestand</li>
        </ul>

        {voorbeeld && (
          <div className="bh-pakket__summary">
            {voorbeeld.regels.map(([kop, bedrag]) => <div key={kop}><span>{kop}</span><strong>{bedrag}</strong></div>)}
          </div>
        )}

        {tegen && <div className="bh-pakket__warn"><AlertCircle size={14} /> <span>{tegen}{voorbeeld?.blokkade && !nu?.fout && <> <Link href={NAKIJK_SCHERM} style={{ textDecoration: 'underline', textUnderlineOffset: 3 }}>Kijk ze na</Link></>}</span></div>}
        {nu?.fout && <Button variant="ghost" onClick={() => { setBekeken(null); setPoging(n => n + 1); }}>Opnieuw proberen</Button>}
        {canLock && voorbeeld.btw_open > 0 && !generated && (
          <div className="bh-pakket__warn">
            <AlertCircle size={14} />
            {voorbeeld.btw_open === 1 ? 'Bevestig eerst de btw op 1 bon.' : `Bevestig eerst de btw op ${voorbeeld.btw_open} bonnen.`} Na het vergrendelen kan dat niet meer.
          </div>
        )}
        {voorbeeld && voorbeeld.nakijken.length > 0 && (
          <div className="bh-pakket__nakijken">
            <strong>Nog nakijken</strong>
            <ul>{voorbeeld.nakijken.map((z, i) => <li key={i}>{z}</li>)}</ul>
          </div>
        )}

        {/* Margelek-tile als er alerts zijn deze maand */}
        {margelek && margelek.alerts_count > 0 && (
          <div style={{
            display: 'flex',
            gap: 10,
            padding: '10px 12px',
            background: 'rgba(245,158,11,.08)',
            border: '1px solid rgba(245,158,11,.25)',
            borderRadius: 8,
            marginBottom: 14,
            fontSize: 12,
            color: 'var(--muted-light)',
            alignItems: 'flex-start',
          }}>
            <AlertCircle size={14} style={{ color: 'var(--amber, #f59e0b)', flexShrink: 0, marginTop: 1 }} />
            <div>
              <strong style={{ color: 'var(--text, #f5f5f5)' }}>Margelek deze maand:</strong>
              {' '}{margelek.alerts_count} prijs-shifts bij leveranciers, totaal impact{' '}
              <strong style={{ color: margelek.total_impact_eur < 0 ? 'var(--red, #ef4444)' : 'var(--green, #22c55e)' }}>
                € {Math.abs(margelek.total_impact_eur).toFixed(2)}{margelek.total_impact_eur < 0 ? ' verlies' : ' winst'}
              </strong>.{' '}
              <Link href="/leveranciers" style={{ color: 'var(--gold, #eab750)' }}>open alerts ↗</Link>
            </div>
          </div>
        )}

        {vraag ? (
          <OpnieuwVastleggen vast={vraag} bezig={generating} ja={() => generatePakket(true)} nee={() => setGevraagd(null)} />
        ) : !generated ? (
          <Button
            icon={canLock ? <ShieldCheck size={14} /> : undefined}
            loading={generating}
            onClick={() => generatePakket()}
            disabled={!canLock}
          >
            {generating
              ? 'Pakket bouwen…'
              : canLock
                ? `Vergrendel ${periodMode === 'maand' ? 'maand' : periodMode === 'kwartaal' ? 'kwartaal' : 'jaar'} en maak pakket`
                : nu ? 'Kan nog niet' : 'Cijfers ophalen…'}
          </Button>
        ) : (
          <>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 14 }}>
              <Button variant="ghost" icon={<Download size={14} />} onClick={() => download(generated.pdfUrl, generated.pdfName)}>Download PDF</Button>
              <Button variant="ghost" icon={<Download size={14} />} onClick={() => download(generated.csvUrl, generated.csvName)}>Download CSV</Button>
              <Button variant="ghost" icon={<Download size={14} />} loading={zipBuilding} onClick={downloadZip}>
                {zipBuilding ? 'ZIP bouwen…' : `Download ZIP${generated.bonnenWithImage > 0 ? ` (${generated.bonnenWithImage} foto's)` : ''}`}
              </Button>
            </div>
            {settings?.bonnen_retentie_jaar && (
              <div style={{
                fontSize: 11,
                color: 'var(--muted)',
                marginBottom: 12,
                padding: '6px 10px',
                background: 'rgba(99,102,241,.06)',
                border: '1px solid rgba(99,102,241,.18)',
                borderRadius: 6,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
              }}>
                <ShieldCheck size={12} style={{ color: '#818cf8' }} />
                Bewaard tot {new Date(new Date().getFullYear() + (settings.bonnen_retentie_jaar || 7), new Date().getMonth(), new Date().getDate()).toLocaleDateString('nl-NL', { year: 'numeric', month: 'long' })} (Art. 52 AWR · {settings.bonnen_retentie_jaar} jaar)
              </div>
            )}
            <div className="bh-pakket__email">
              <h3 style={{ display: 'inline-flex', alignItems: 'center', gap: 6, margin: '12px 0 8px', fontSize: 14, fontWeight: 600 }}>
                <Mail size={14} /> Direct naar je boekhouder mailen
              </h3>
              <p style={{ fontSize: 12, color: 'var(--muted)', margin: '0 0 8px' }}>
                Stuurt PDF + CSV als bijlage. {settings?.boekhouder_email
                  ? <>Standaard naar <strong>{settings.boekhouder_email}</strong>.</>
                  : <>Geen email ingesteld <Link href="#" onClick={(e) => { e.preventDefault(); setEmailOverride('boekhouder@'); }}>vul hieronder in</Link>.</>
                }
              </p>
              <input
                type="email"
                placeholder={settings?.boekhouder_email || 'boekhouder@kantoor.nl'}
                value={emailOverride}
                onChange={e => setEmailOverride(e.target.value)}
                style={{ width: '100%', background: 'var(--card-solid)', color: 'var(--text, #f5f5f5)', border: '1px solid var(--border, color-mix(in srgb, var(--text) 12%, transparent))', borderRadius: 8, padding: '8px 12px', fontSize: 13, marginBottom: 8 }}
              />
              <textarea
                placeholder="Optionele begeleidende boodschap (bv. 'Eerste maand zelf gedaan, kun je dit checken?')"
                value={customMessage}
                onChange={e => setCustomMessage(e.target.value)}
                rows={2}
                style={{ width: '100%', background: 'var(--card-solid)', color: 'var(--text, #f5f5f5)', border: '1px solid var(--border, color-mix(in srgb, var(--text) 12%, transparent))', borderRadius: 8, padding: '8px 12px', fontSize: 13, marginBottom: 8, resize: 'vertical' }}
              />
              <Button
                icon={<Mail size={14} />}
                loading={emailing}
                onClick={emailToBoekhouder}
                disabled={!recipientEmail}
                style={{ width: '100%', justifyContent: 'center' }}
              >
                {emailing ? 'Versturen…' : recipientEmail ? `Verstuur naar ${recipientEmail}` : 'Geen email ingesteld'}
              </Button>
            </div>
          </>
        )}

        {message && <div className="bh-pakket__msg">{message}</div>}
      </section>

      {/* Boekhouder-settings inline */}
      <section className="bh-pakket__card" style={{ flex: '0 0 320px', maxWidth: 360 }}>
        <header>
          <h2 style={{ fontSize: 18 }}><Settings size={14} /> Boekhouder-instellingen</h2>
          <p>Eenmalig invullen — gebruikt voor email-versturen.</p>
        </header>
        <BoekhouderSettingsForm settings={settings} onSaved={(s) => setSettings(s)} />
      </section>
    </div>
  );
}

function BoekhouderSettingsForm({ settings, onSaved }: { settings: any; onSaved: (s: any) => void }) {
  const [email, setEmail] = useState('');
  const [naam, setNaam] = useState('');
  const [threshold, setThreshold] = useState(0.85);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(function () {
    if (settings) {
      setEmail(settings.boekhouder_email || '');
      setNaam(settings.boekhouder_naam || '');
      setThreshold(Number(settings.ai_classify_threshold) || 0.85);
    }
  }, [settings]);

  async function save() {
    setSaving(true); setMsg(null);
    try {
      const r = await fetch('/api/boekhouder/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          boekhouder_email: email,
          boekhouder_naam: naam,
          ai_classify_threshold: threshold,
        }),
      });
      const j = await r.json();
      if (!r.ok) setMsg('Fout: ' + (j.error || 'onbekend'));
      else {
        setMsg('✓ Opgeslagen');
        onSaved({ ...settings, boekhouder_email: email, boekhouder_naam: naam, ai_classify_threshold: threshold });
      }
    } catch (err: any) {
      setMsg('Fout: ' + (err?.message || 'onbekend'));
    } finally { setSaving(false); }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <label style={{ fontSize: 12, color: 'var(--muted)' }}>Naam boekhouder</label>
      <input
        type="text"
        placeholder="bv. Jan Visser"
        value={naam}
        onChange={e => setNaam(e.target.value)}
        style={{ background: 'var(--card-solid)', color: 'var(--text, #f5f5f5)', border: '1px solid var(--border, color-mix(in srgb, var(--text) 12%, transparent))', borderRadius: 8, padding: '7px 10px', fontSize: 13 }}
      />
      <label style={{ fontSize: 12, color: 'var(--muted)' }}>Email-adres</label>
      <input
        type="email"
        placeholder="jan@kantoor.nl"
        value={email}
        onChange={e => setEmail(e.target.value)}
        style={{ background: 'var(--card-solid)', color: 'var(--text, #f5f5f5)', border: '1px solid var(--border, color-mix(in srgb, var(--text) 12%, transparent))', borderRadius: 8, padding: '7px 10px', fontSize: 13 }}
      />
      <label style={{ fontSize: 12, color: 'var(--muted)' }}>
        AI auto-accept drempel: {Math.round(threshold * 100)}%
        <br />
        <span style={{ fontSize: 10, color: 'var(--muted)' }}>Lager = meer auto-accept, hoger = meer naar twijfel</span>
      </label>
      <input
        type="range"
        min={0.5}
        max={1}
        step={0.05}
        value={threshold}
        onChange={e => setThreshold(Number(e.target.value))}
      />
      <Button onClick={save} loading={saving} style={{ marginTop: 8, justifyContent: 'center' }}>
        {saving ? 'Opslaan…' : 'Opslaan'}
      </Button>
      {msg && <div style={{ fontSize: 12, color: msg.startsWith('✓') ? 'var(--green, #22c55e)' : 'var(--red, #ef4444)' }}>{msg}</div>}
    </div>
  );
}

interface ArchiefPakket {
  id: number;
  period_year: number;
  period_month: number | null;
  bonnen_count: number;
  facturen_count: number;
  total_purchases_eur: number;
  total_sales_eur: number;
  btw_af_te_dragen_eur: number;
  voorraadwaarde_eur: number | null;
  status: string;
  sent_to_email: string | null;
  sent_at: string | null;
  locked_at: string | null;
  created_at: string;
}

function ArchiefTab() {
  const showToast = useToast();
  const [pakketten, setPakketten] = useState<ArchiefPakket[]>([]);
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState<string | null>(null);
  const [vraag, setVraag] = useState<{ id: number; kind: 'pdf' | 'csv'; vast: AlVastgelegd } | null>(null);

  const laad = useCallback(function () {
    return fetch('/api/boekhouder/pakket', { credentials: 'include' })
      .then(r => r.ok ? r.json() : null)
      .then(j => { if (j?.pakketten) setPakketten(j.pakketten); })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);
  useEffect(function () { void laad(); }, [laad]);

  async function regenerate(p: ArchiefPakket, kind: 'pdf' | 'csv', opnieuw = false) {
    const m = `${p.period_year}-${String(p.period_month).padStart(2, '0')}`;
    setDownloading(`${m}-${kind}`);
    try {
      const r = await fetch('/api/boekhouder/pakket', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ month: m, ...(opnieuw && { opnieuw_vastleggen: true }) }),
      });
      const j = await r.json();
      if (j.al_vastgelegd) { setVraag({ id: p.id, kind, vast: { ...j.al_vastgelegd, tekst: j.error } }); return; }
      setVraag(null);
      if (!r.ok) { showToast('Fout: ' + (j.error || 'onbekend'), 'error'); return; }
      if (j.opnieuw_vastgelegd) { showToast(`Het pakket voor ${j.period_label} is opnieuw vastgelegd.`, 'success'); void laad(); }
      else if (j.gewijzigd) showToast('Er is na het vastleggen nog iets veranderd. In dit bestand staan de cijfers van nu.', 'info');
      const a = document.createElement('a');
      a.href = kind === 'pdf' ? j.pdf_data_url : j.csv_data_url;
      a.download = kind === 'pdf' ? j.pdf_filename : j.csv_filename;
      a.click();
    } finally { setDownloading(null); }
  }

  if (loading) return <Lijst><Leeg titel="Archief laden…" /></Lijst>;
  if (pakketten.length === 0) return <Lijst><Leeg icoon={<Archive size={20} />} titel="Nog geen pakketten" tekst="Zodra je een periode vergrendelt, staat het pakket hier." /></Lijst>;

  return (
    <div className="wb-lijst bk-tabel">
    <ul className="bh-rows">
      {pakketten.map(function (p) {
        const periodLabel = p.period_month
          ? new Date(p.period_year, p.period_month - 1, 1).toLocaleDateString('nl-NL', { year: 'numeric', month: 'long' })
          : String(p.period_year);
        const pdfKey = `${p.period_year}-${String(p.period_month).padStart(2, '0')}-pdf`;
        const csvKey = `${p.period_year}-${String(p.period_month).padStart(2, '0')}-csv`;
        return (
          <li key={p.id} className={'bh-row bh-row--verified'}>
            <div className="bh-row__main" style={{ cursor: 'default' }}>
              <span className="bh-row__date">{periodLabel}</span>
              <span className="bh-row__leverancier">
                {p.bonnen_count} bonnen · {p.facturen_count} facturen
              </span>
              <span className="bh-row__totaal">{fmtEur(p.total_purchases_eur)}</span>
              <span className="bh-row__cat">
                <span className="bh-row__cat-label">
                  Af te dragen BTW: <strong>{fmtEur(p.btw_af_te_dragen_eur)}</strong>
                </span>
              </span>
              <div style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap' }}>
                <Button
                  variant="ghost"
                  size="sm"
                  icon={<Download size={12} />}
                  loading={downloading === pdfKey}
                  onClick={() => p.period_month && regenerate(p, 'pdf')}
                  disabled={!p.period_month}
                >
                  PDF
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  icon={<Download size={12} />}
                  loading={downloading === csvKey}
                  onClick={() => p.period_month && regenerate(p, 'csv')}
                  disabled={!p.period_month}
                >
                  CSV
                </Button>
              </div>
              {p.status === 'concept'
                ? <span className="bh-status bh-status--warn">niet op slot</span>
                : p.sent_at
                ? <span className="bh-status bh-status--ok" title={`Verstuurd naar ${p.sent_to_email}`}>
                    <Mail size={10} /> verstuurd
                  </span>
                : <span className="bh-status bh-status--locked"><ShieldCheck size={10} /> vergrendeld</span>}
            </div>
            {vraag?.id === p.id && <OpnieuwVastleggen vast={vraag.vast} bezig={downloading !== null} ja={() => regenerate(p, vraag.kind, true)} nee={() => setVraag(null)} />}
          </li>
        );
      })}
    </ul>
    </div>
  );
}

interface VerkoopRow {
  id: number;
  nummer: string;
  datum: string | null;
  client_naam: string;
  status: string;
  rgs_code: string;
  rgs_label: string;
  netto_eur: number;
  btw_9_eur: number;
  btw_21_eur: number;
  totaal_eur: number;
  locked_at: string | null;
}

function VerkoopTab({ month, rangeMode }: { month: string; rangeMode: 'last3' | 'month' }) {
  const [rows, setRows] = useState<VerkoopRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [salesCodes, setSalesCodes] = useState<Array<{ code: string; label: string }>>([]);

  const fetchData = useCallback(async function () {
    setLoading(true);
    try {
      /* 'Maand' → precieze maand; anders (overzicht) → alle facturen zodat een
         betaalde factuur van een eerdere maand altijd zichtbaar blijft. */
      const scope = rangeMode === 'month' ? `month=${month}` : 'range=all';
      const r = await fetch(`/api/boekhouder/facturen?${scope}`, { credentials: 'include' });
      if (r.ok) {
        const j = await r.json();
        setRows(j.rows || []);
        setSalesCodes(j.sales_codes || []);
      }
    } finally { setLoading(false); }
  }, [month, rangeMode]);

  useEffect(function () { fetchData(); }, [fetchData]);

  async function changeCode(id: number, code: string) {
    await fetch('/api/boekhouder/facturen', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ id, rgs_code: code }),
    });
    await fetchData();
  }

  const totals = useMemo(function () {
    return rows.reduce(function (acc, r) {
      acc.netto += r.netto_eur;
      acc.btw9 += r.btw_9_eur;
      acc.btw21 += r.btw_21_eur;
      acc.totaal += r.totaal_eur;
      return acc;
    }, { netto: 0, btw9: 0, btw21: 0, totaal: 0 });
  }, [rows]);

  if (loading) return <Lijst><Leeg titel="Verkoopfacturen laden…" /></Lijst>;
  if (rows.length === 0) return <Lijst><Leeg icoon={<Receipt size={20} />} titel="Geen verkoopfacturen" tekst={rangeMode === 'month' ? `Geen verkoopfacturen voor ${month}.` : 'Er zijn nog geen verkoopfacturen.'} /></Lijst>;

  return (
    <>
      <div className="bh-pakket__summary" style={{ marginBottom: 16 }}>
        <div><span>Facturen</span><strong>{rows.length}</strong></div>
        <div><span>Netto</span><strong>{fmtEur(totals.netto)}</strong></div>
        <div><span>BTW 9% (food)</span><strong>{fmtEur(totals.btw9)}</strong></div>
        <div><span>BTW 21% (overig)</span><strong>{fmtEur(totals.btw21)}</strong></div>
      </div>
      <div className="wb-lijst bk-tabel">
      <ul className="bh-rows">
        {rows.map(function (r) {
          return (
            <li key={r.id} className={'bh-row bh-row--' + (r.locked_at ? 'verified' : 'auto_accepted')}>
              <div className="bh-row__main" style={{ cursor: 'default' }}>
                <span className="bh-row__date">{fmtDate(r.datum)}</span>
                <span className="bh-row__leverancier">{r.client_naam} — <span style={{ color: 'var(--muted)' }}>#{r.nummer}</span></span>
                <span className="bh-row__totaal">{fmtEur(r.totaal_eur)}</span>
                <select
                  value={r.rgs_code}
                  onChange={e => changeCode(r.id, e.target.value)}
                  disabled={!!r.locked_at}
                  style={{ background: 'var(--card-solid)', color: 'var(--text, #f5f5f5)', border: '1px solid var(--border, color-mix(in srgb, var(--text) 12%, transparent))', borderRadius: 6, padding: '4px 8px', fontSize: 12 }}
                >
                  {salesCodes.map(c => (
                    <option key={c.code} value={c.code}>{c.label}</option>
                  ))}
                </select>
                <span className="bh-row__event" style={{ visibility: 'hidden' }}>—</span>
                {r.locked_at
                  ? <span className="bh-status bh-status--locked"><ShieldCheck size={10} /> vergrendeld</span>
                  : <span className="bh-status bh-status--ok"><Check size={10} /> {r.status}</span>}
              </div>
            </li>
          );
        })}
      </ul>
      </div>
    </>
  );
}
