'use client';

import React, { useState, useEffect, useMemo } from 'react';
import Link from 'next/link';
import { Flame, Plus, X, ChevronRight, Car } from 'lucide-react';
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import { useSupabase } from '@/lib/useSupabase';
import { useAuth } from '@/lib/AuthContext';
import { calcMargeForOfferte, calcLineTotals, MAANDEN_KORT, plural } from '@/lib/utils';
import { detectAllConflicts } from '@/lib/conflictDetection';
import type {
  DbEvent, Offerte, Factuur, InventoryItem, Klant, Bon, Leverancier,
  DbCourse, DbEventAllergy, PrepTask, PrepSuggestion, Gerecht,
  MargeAlert,
} from '@/types';
import dynamic from 'next/dynamic';
import type { ChecklistData } from '@/components/onboarding/OnboardingChecklist';

/* Pre-launch P1 code-splits — deze 5 sub-components renderen alleen
 * conditioneel (state-driven, onboarding-state, of data>0). Door ze via
 * next/dynamic met ssr:false te laden krimpt de initial JS-bundle voor
 * de root-route fors. Meet impact met `npm run analyze`. */
const EventWizard = dynamic(() => import('@/components/EventWizard'), { ssr: false });
const OnboardingChecklist = dynamic(() => import('@/components/onboarding/OnboardingChecklist'), { ssr: false });
const PersonaQuiz = dynamic(() => import('@/components/onboarding/PersonaQuiz'), { ssr: false });
import { LoadingState } from '@/components/LoadingState';
import { useBrandLogo } from '@/lib/useBrandLogo';
import { trackOnce } from '@/lib/track';

// Today-redesign components
import GreetingStrip from '@/components/dashboard/today/GreetingStrip';
import VoorraadBel from '@/components/voorraad/VoorraadBel';
import EventHero, { type EventHeroEvent } from '@/components/dashboard/today/EventHero';
import AIQuickPrompts from '@/components/dashboard/today/AIQuickPrompts';
import type { QuickPrompt } from '@/components/dashboard/today/AIPromptDrawer';
const AIPromptDrawer = dynamic(() => import('@/components/dashboard/today/AIPromptDrawer'), { ssr: false });
const BusinessCharts = dynamic(() => import('@/components/dashboard/today/BusinessCharts'), { ssr: false });
import KPIStrip, { type KpiItem } from '@/components/dashboard/today/KPIStrip';
import KPIStripEmpty from '@/components/dashboard/today/KPIStripEmpty';
import AttentionPanel, { type AttentionItem, type AttentionSeverity } from '@/components/dashboard/today/AttentionPanel';
import QuickActions from '@/components/dashboard/today/QuickActions';
import TakenLijst from '@/components/dashboard/today/TakenLijst';
import { voegTakenSamen, type Taak, type TaakUrgentie } from '@/lib/today/taken-samenvoegen';
import { wegzetTakenNaarTaken } from '@/lib/today/wegzet-taken';
import { notitiesNaarTaken } from '@/lib/today/notitie-taken';
import { useOpenNotities } from '@/lib/today/useOpenNotities';
import { bestellingTaken } from '@/lib/today/bestelling-taken';
import { useBestellingSeintje } from '@/lib/today/useBestellingSeintje';

// Today-data helpers
import { computeRevenueMix } from '@/lib/today/revenue-mix';
import { localMonthKey } from '@/lib/today/date-keys';
import { isOpenstaand, isVervallen } from '@/lib/factuurStatus';
import { compute6MonthRevenue } from '@/lib/today/revenue-buckets';
import { computeSupplierSpend } from '@/lib/today/supplier-spend';
import {
  trendDaysToNext, trendEventsPerDay, trendMonthRevenue, trendPipelineEuro,
  trendOpenInvoices, trendStockLow, trendStockValue, trendUnbookedReceipts, trendMargin,
} from '@/lib/today/kpi-trends';
import { computeTimelineItems } from '@/lib/today/timeline-items';
import { computeCandidates, type BriefingInput } from '@/lib/today-briefing-rules';
import { formatEur, formatPercent } from '@/lib/format';

export default function DashboardPage() {
  const { user } = useAuth();
  const [alleTakenOpen, setAlleTakenOpen] = useState(false);
  const brand = useBrandLogo();
  const ev = useSupabase<DbEvent>('events', []);
  const fac = useSupabase<Factuur>('facturen', []);
  const off = useSupabase<Offerte>('offertes', []);
  const inv = useSupabase<InventoryItem>('inventory', []);
  const sug = useSupabase<PrepSuggestion>('prep_suggestions', []);
  const ger = useSupabase<Gerecht>('gerechten', []);
  const pt = useSupabase<PrepTask>('prep_tasks', []);
  const kl = useSupabase<Klant>('klanten', []);
  /* Alleen de kolommen die deze pagina gebruikt: het aantal nog niet geboekte
     bonnen en de uitgaven per leverancier. Met `*` kwam ook `image_url` mee —
     bij oudere bonnen staat de foto daar als base64 in, samen goed voor 130 KB
     van de 243 KB die deze pagina ophaalde. */
  const bnn = useSupabase<Bon>('bonnen', [], {
    columns: 'id, processed_at, leverancier_id, netto_bedrag, totaal_bedrag, bon_items, datum, created_at',
  });
  const lev = useSupabase<Leverancier>('leveranciers', []);
  const cio = useSupabase<{ id: string; status: string; window_end: string | null; leverancier_id: number | null; sent_at: string | null }>('concept_inkoop_orders', []);
  const crs = useSupabase<DbCourse>('courses', []);
  const ealg = useSupabase<DbEventAllergy>('event_allergies', []);
  const ma = useSupabase<MargeAlert>('marge_alerts', []);
  const lds = useSupabase<{ id: number; naam: string; status: string; created_at: string; follow_up_at: string | null }>('leads', []);
  /* Wegzet-taken uit de webshop (BA-6): de view winkel_wegzet_taken, met id =
     order_id. Alleen naam en ordernummer, geen contactgegevens. Ontbreekt de
     view nog (migratie niet gedraaid), dan blijft dit leeg. */
  const wgz = useSupabase<{ id: number }>('winkel_wegzet_taken', [], {
    columns: 'id, order_id, nummer, naam, afhaalmoment, ophalen_binnen_24u, regels',
  });
  /* Realtime werkt niet op een view: daarom elke minuut en bij terugkomen in
     het venster opnieuw ophalen, zodat een net betaalde order zonder herladen
     als taak verschijnt. */
  const wegzetVerversen = wgz.refetch;
  /* Notities uit de souschef: het hele team ziet ze en kan ze afvinken. */
  const notities = useOpenNotities();
  useEffect(() => {
    const t = window.setInterval(wegzetVerversen, 60_000);
    window.addEventListener('focus', wegzetVerversen);
    return () => {
      window.clearInterval(t);
      window.removeEventListener('focus', wegzetVerversen);
    };
  }, [wegzetVerversen]);

  const events: DbEvent[] = ev.data || [];
  const facturen: Factuur[] = fac.data || [];
  const offertes: Offerte[] = off.data || [];
  const inventory: InventoryItem[] = inv.data || [];
  const suggestions: PrepSuggestion[] = sug.data || [];
  const gerechtenData: Gerecht[] = ger.data || [];
  const prepTasks: PrepTask[] = pt.data || [];
  const klanten: Klant[] = kl.data || [];
  const bonnen: Bon[] = bnn.data || [];
  const leveranciers: Leverancier[] = lev.data || [];
  const conceptOrders = cio.data || [];
  const courses: DbCourse[] = crs.data || [];
  const eventAllergies: DbEventAllergy[] = ealg.data || [];
  const margeAlerts: MargeAlert[] = (ma.data || []).filter((a) => a.status === 'open');

  const [currentTime, setCurrentTime] = useState(new Date());
  /* Zelf ingevoerde bestellingen (mail, telefoon) een week van tevoren op Vandaag. */
  const seintjeRijen = useBestellingSeintje(currentTime);
  const [greeting, setGreeting] = useState('Welkom');
  const [isMounted, setIsMounted] = useState(false);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [selectedEvent, setSelectedEvent] = useState<any | null>(null);
  const [aiPrompt, setAiPrompt] = useState<QuickPrompt | null>(null);

  useEffect(() => {
    setIsMounted(true);
    const timer = setInterval(() => setCurrentTime(new Date()), 60000);
    const hour = new Date().getHours();
    if (hour < 6) setGreeting('Goedenacht');
    else if (hour < 12) setGreeting('Goedemorgen');
    else if (hour < 18) setGreeting('Goedemiddag');
    else setGreeting('Goedenavond');
    return () => clearInterval(timer);
  }, []);

  // Activation-tracking — fire-and-forget
  useEffect(() => {
    if (user?.id) {
      trackOnce('signup_completed', `signup_${user.id}`, { userId: user.id });
    }
  }, [user?.id]);

  // ─── Basis-derivations ────────────────────────────────────────────────
  const today = new Date().toISOString().slice(0, 10);
  const today7 = new Date(); today7.setDate(today7.getDate() + 7);
  const today7Iso = today7.toISOString().slice(0, 10);

  /* Alleen verstuurde facturen zijn een vordering — concepten telden hier mee. */
  const openFacturen = facturen.filter(isOpenstaand);
  let openFacturenBedrag = 0;
  openFacturen.forEach((f) => {
    (f.items || []).forEach((it) => { openFacturenBedrag += (it.qty || 0) * (it.prijs || 0); });
  });

  const lowStockItems = inventory.filter((i) => (i.current_stock || 0) < (i.min_stock || 0));
  const pendingSuggestions = suggestions.filter((s) => s.status === 'pending');

  const openOffertes = offertes.filter((o) => o.status === 'concept' || o.status === 'verzonden');
  const _calcMarge = (o) => calcMargeForOfferte(o, gerechtenData, inventory);

  const lowMargeOffertes = offertes.filter((o) => {
    if (!o.menu_selectie || (Array.isArray(o.menu_selectie) && o.menu_selectie.length === 0)) return false;
    return _calcMarge(o).margePct < 40;
  }).slice(0, 3);

  const nextEventsList = events
    .filter((e) => e.date >= today && (e.status as string) !== 'geannuleerd')
    .sort((a, b) => (a.date < b.date ? -1 : 1));

  const heroRow = nextEventsList[0] || null;

  const curMonthPrefix = localMonthKey(new Date());
  const monthEvents = events.filter(
    (e) => e.date?.startsWith(curMonthPrefix)
      && e.status !== 'cancelled' && (e.status as string) !== 'geannuleerd',
  );
  const monthRevenue = monthEvents.reduce((s: number, e) => s + ((e.guests || 0) * (e.ppp || 0)), 0);
  const heroRevenue = heroRow ? (heroRow.guests || 0) * (heroRow.ppp || 0) : 0;

  // ─── Command-center signalen ──────────────────────────────────────────
  const upcomingForConflict = events.filter((e) =>
    e.date >= today && e.status !== 'cancelled' && (e.status as string) !== 'geannuleerd',
  );
  const conflictResult = detectAllConflicts(upcomingForConflict);
  const criticalConflicts = conflictResult.conflicts.filter((c) => c.severity === 'critical');

  const verlopenFacturen = facturen.filter((f) => isVervallen(f, today));
  const binnenkortVervallen = facturen.filter((f) =>
    isOpenstaand(f) && f.vervaldatum && f.vervaldatum >= today && f.vervaldatum <= today7Iso,
  );
  const calcFactuurBedrag = (f) =>
    (f.items || []).reduce((s: number, it) => s + (it.qty || 0) * (it.prijs || 0), 0);
  const verlopenTotaal = verlopenFacturen.reduce((s: number, f) => s + calcFactuurBedrag(f), 0);

  const heroCompletion = heroRow ? {
    coursesIngevuld: courses.some((c) => c.event_id === heroRow.id),
    allergiesIngevuld: eventAllergies.some((a) => a.event_id === heroRow.id),
    prepIngeplannd: prepTasks.some((p) => p.event_id === heroRow.id),
    confirmed: heroRow.status === 'confirmed',
  } : null;

  function nextBtwDeadline(): { daysUntil: number; dateLabel: string } | null {
    const now = new Date();
    const m = now.getMonth();
    const deadlineMonths = [3, 6, 9, 0];
    let dd: Date | null = null;
    for (const dm of deadlineMonths) {
      const yr = (dm === 0 && m >= 9) ? now.getFullYear() + 1 : now.getFullYear();
      const candidate = new Date(yr, dm, 1);
      if (candidate > now) { dd = candidate; break; }
    }
    if (!dd) return null;
    const diff = Math.ceil((dd.getTime() - now.getTime()) / 86400000);
    return { daysUntil: diff, dateLabel: dd.toLocaleDateString('nl-NL', { day: 'numeric', month: 'long' }) };
  }
  const btwDeadline = nextBtwDeadline();

  const conceptFacturenVoorAfgerondeEvents = facturen.filter((f) => {
    if (f.status !== 'concept') return false;
    const linkedEvent = events.find((e) => e.client_naam === f.client_naam || e.id === f.event_id);
    return linkedEvent && linkedEvent.date < today;
  });

  const eventIdsMetPrep = new Set(prepTasks.map((t) => t.event_id));
  const upcomingZonderPrep = events.filter((e) => {
    if (!e.date || e.date < today || e.date > today7Iso) return false;
    if ((e.status as string) === 'geannuleerd') return false;
    return !eventIdsMetPrep.has(e.id);
  });

  const upcomingZonderPrepMonth = events.filter((e) => {
    if (!e.date || e.date < today) return false;
    if ((e.status as string) === 'geannuleerd') return false;
    const daysAway = Math.ceil((new Date(e.date).getTime() - new Date(today).getTime()) / 86400000);
    return daysAway <= 30 && !eventIdsMetPrep.has(e.id);
  });

  /* S4-fase-1: dashboard-banner voor events zonder menukaart. Een event heeft
     "geen menukaart" als z'n gekoppelde offerte nog geen template_id heeft —
     de ondernemer is dus niet door de menukaart-editor gegaan. Brand-default
     volstaat technisch maar Sam wil expliciete bevestiging per event. */
  const offerteIdsZonderMenukaart = new Set(
    offertes.filter((o) => !o.menukaart_template_id).map((o) => o.id),
  );
  const upcomingZonderMenukaart = events.filter((e) => {
    if (!e.date || e.date < today) return false;
    if ((e.status as string) === 'geannuleerd') return false;
    const daysAway = Math.ceil((new Date(e.date).getTime() - new Date(today).getTime()) / 86400000);
    if (daysAway > 60) return false;
    const offerteId = (e as DbEvent & { offerte_id?: number }).offerte_id;
    return offerteId != null && offerteIdsZonderMenukaart.has(offerteId);
  });

  /* Events binnen 60d ZONDER gekoppelde offerte — kunnen technisch geen menukaart hebben.
     Aparte attention-item: moet eerst offerte aanmaken voordat menukaart-design kan. */
  const upcomingZonderOfferte = events.filter((e) => {
    if (!e.date || e.date < today) return false;
    if ((e.status as string) === 'geannuleerd') return false;
    const daysAway = Math.ceil((new Date(e.date).getTime() - new Date(today).getTime()) / 86400000);
    if (daysAway > 60) return false;
    return (e as DbEvent & { offerte_id?: number }).offerte_id == null;
  });

  const offertesMetMenu = offertes.filter((o) => o.menu_selectie);
  const margins = offertesMetMenu.map((o) => _calcMarge(o).margePct || 0);
  const avgMarge = margins.length > 0 ? margins.reduce((s, m) => s + m, 0) / margins.length : 0;

  const sixMonthsAgo = new Date(); sixMonthsAgo.setMonth(sixMonthsAgo.getMonth() - 6);
  const sixMonthsAgoIso = sixMonthsAgo.toISOString().slice(0, 10);
  const klantenZonderRecentEvent = klanten.filter((k) => {
    const lastEvent = events
      .filter((e) => e.client_naam === k.naam && e.date)
      .sort((a, b) => b.date.localeCompare(a.date))[0];
    return !lastEvent || lastEvent.date < sixMonthsAgoIso;
  }).slice(0, 5);

  const onboardingData: ChecklistData = {
    hasLogo: !!brand?.logoUrl,
    hasOwnGerecht: gerechtenData.length > 0,
    hasRealOfferte: offertes.length > 0,
    hasSentOfferte: offertes.some((o) => o.status === 'verzonden' || o.status === 'geaccepteerd'),
  };

  const sentOffertesCount = offertes.filter((o) => o.status === 'verzonden' || o.status === 'geaccepteerd').length;
  useEffect(() => {
    if (sentOffertesCount > 0) {
      trackOnce('first_offerte_sent', 'first_offerte_sent', { count: sentOffertesCount });
    }
  }, [sentOffertesCount]);

  const unbookedReceiptsCount = bonnen.filter((b) => !b.processed_at).length;

  /* Pillar #5 — Empty-state never blank. Fresh tenant = nieuwe Pro-tier user
     die noch demo-data heeft ingeladen noch zelf data heeft toegevoegd.
     Bestaat uit lege events/offertes/klanten — alle drie nodig zodat we niet
     per ongeluk hide-en bij iemand die alleen klanten heeft toegevoegd. */
  const isFreshTenant = events.length === 0 && offertes.length === 0 && klanten.length === 0;

  // ─── EventHero data ────────────────────────────────────────────────────
  const heroEvent: EventHeroEvent | null = heroRow ? {
    id: heroRow.id,
    name: heroRow.name || 'Event',
    date: heroRow.date,
    daysAway: Math.max(0, Math.ceil((new Date(heroRow.date).getTime() - new Date(today).getTime()) / 86400000)),
    guests: heroRow.guests || 0,
    revenue: heroRevenue,
    location: heroRow.location || null,
    status: heroRow.status || null,
    type: heroRow.type || 'BBQ Catering',
  } : null;

  // ─── BusinessCharts data ──────────────────────────────────────────────
  const revenueMix = computeRevenueMix(events);
  const monthBuckets = compute6MonthRevenue(events);
  const supplierRows = computeSupplierSpend(bonnen, leveranciers, 5);

  // ─── KPIStrip data ────────────────────────────────────────────────────
  const pipelineEuro = openOffertes.reduce((s: number, o) => {
    return s + (calcLineTotals(o.items).totaal || (o.aantal_gasten || 0) * (o.basis_prijs_pp || 0));
  }, 0);
  const stockValue = inventory.reduce(
    (s: number, i) => {
      /* Legacy DB-rijen kunnen `prijs_per_unit` of `inkoop_prijs` hebben
         i.p.v. de nieuwe `purchase_price` kolom. Cast om beide pads te
         kunnen lezen zonder de typed lookup te verliezen. */
      const legacy = i as InventoryItem & { prijs_per_unit?: number; inkoop_prijs?: number };
      const unitPrice = legacy.prijs_per_unit ?? legacy.inkoop_prijs ?? i.purchase_price ?? 0;
      return s + (i.current_stock || 0) * unitPrice;
    },
    0,
  );

  const kpis: KpiItem[] = [
    {
      id: 'days-next',
      label: 'Tot volgend event',
      value: heroEvent ? `${heroEvent.daysAway}` : '—',
      sub: heroEvent ? `${heroEvent.name}` : 'Geen event',
      tone: 'default',
      trend: trendDaysToNext(events),
      href: '/agenda',
    },
    {
      id: 'events-week',
      label: 'Events deze week',
      value: `${nextEventsList.filter((e) => e.date <= today7Iso).length}`,
      sub: 'komende 7 dagen',
      tone: 'default',
      trend: trendEventsPerDay(events),
      href: '/agenda',
    },
    {
      id: 'revenue',
      label: 'Omzet deze maand',
      value: `€ ${Math.round(monthRevenue).toLocaleString('nl-NL')}`,
      sub: MAANDEN_KORT?.[new Date().getMonth()] || '',
      tone: 'ok',
      trend: trendMonthRevenue(events),
      href: '/financien',
    },
    {
      id: 'pipeline',
      label: 'Pipeline offertes',
      value: `€ ${Math.round(pipelineEuro).toLocaleString('nl-NL')}`,
      sub: `${openOffertes.length} ${openOffertes.length === 1 ? 'offerte' : 'offertes'} open`,
      tone: 'default',
      trend: trendPipelineEuro(offertes),
      href: '/offertes',
    },
    {
      id: 'open-inv',
      label: 'Open facturen',
      value: `€ ${Math.round(openFacturenBedrag).toLocaleString('nl-NL')}`,
      sub: `${openFacturen.length} stuks · ${verlopenFacturen.length} > 30 dgn`,
      tone: verlopenFacturen.length > 0 ? 'warn' : 'default',
      trend: trendOpenInvoices(facturen),
      href: '/facturen',
    },
    {
      id: 'margin',
      label: 'Marge gemiddeld',
      value: avgMarge > 0 ? `${formatPercent(avgMarge)}` : '—',
      sub: 'Doel ≥ 60%',
      tone: avgMarge >= 60 ? 'ok' : avgMarge >= 40 ? 'warn' : avgMarge > 0 ? 'bad' : 'default',
      trend: trendMargin(avgMarge),
      href: '/financien',
    },
    {
      id: 'stock-val',
      label: 'Voorraadwaarde',
      value: `€ ${Math.round(stockValue).toLocaleString('nl-NL')}`,
      sub: `${inventory.length} items`,
      tone: 'default',
      trend: trendStockValue(inventory),
      href: '/voorraad',
    },
    {
      id: 'stock-low',
      label: 'Onder minimum',
      value: `${lowStockItems.length}`,
      sub: lowStockItems.length > 0 ? 'Bestelling nodig' : 'Op niveau',
      tone: lowStockItems.length > 0 ? 'bad' : 'ok',
      trend: trendStockLow(inventory),
      href: '/voorraad',
    },
    {
      id: 'receipts',
      label: 'Bonnen te boeken',
      value: `${unbookedReceiptsCount}`,
      sub: 'Wacht op verwerking',
      tone: unbookedReceiptsCount > 5 ? 'warn' : 'default',
      trend: trendUnbookedReceipts(unbookedReceiptsCount),
      href: '/financien',
    },
  ];

  // ─── BriefingCandidates voor CompactDagbriefing ─────────────────────────
  // Memoized op data-refs zodat minuut-tick-renders geen nieuwe candidates-array
  // produceren (cache-check + onnodige React-werk). useSupabase muteert deze
  // refs alleen na een echte DB-refetch.
  const briefingInput: BriefingInput = useMemo(() => ({
    today,
    heroEvent: heroEvent ? {
      id: heroEvent.id,
      name: heroEvent.name,
      date: heroEvent.date,
      daysAway: heroEvent.daysAway,
      guests: heroEvent.guests,
    } : null,
    heroCompletion: heroCompletion ? {
      gangen: heroCompletion.coursesIngevuld,
      allergies: heroCompletion.allergiesIngevuld,
      prep: heroCompletion.prepIngeplannd,
      confirmed: heroCompletion.confirmed,
    } : null,
    verlopenFacturen: verlopenFacturen.map((f) => ({
      client: f.client_naam || 'klant',
      bedrag: calcFactuurBedrag(f),
    })),
    verlopenTotaal,
    binnenkortVervallen: binnenkortVervallen.map((f) => ({
      client: f.client_naam || 'klant',
      bedrag: calcFactuurBedrag(f),
      dagen: f.vervaldatum
        ? Math.max(0, Math.ceil((new Date(f.vervaldatum).getTime() - new Date(today).getTime()) / 86400000))
        : 0,
    })),
    conflicts: criticalConflicts.length,
    conceptFacturen: conceptFacturenVoorAfgerondeEvents.map((f) => ({
      client: f.client_naam || 'klant',
    })),
    upcomingZonderPrep: upcomingZonderPrep.slice(0, 5).map((e) => ({
      id: e.id,
      name: e.name || 'event',
      daysAway: e.date
        ? Math.max(0, Math.ceil((new Date(e.date).getTime() - new Date(today).getTime()) / 86400000))
        : 0,
    })),
    lowStockItems: lowStockItems.slice(0, 5).map((i) => ({
      naam: i.naam || 'item',
      categorie: (i.categorie || 'overig').toString().toLowerCase(),
    })),
    upcomingGuests: nextEventsList
      .filter((e) => {
        const d = e.date ? Math.ceil((new Date(e.date).getTime() - new Date(today).getTime()) / 86400000) : 999;
        return d <= 7;
      })
      .reduce((s: number, e) => s + (e.guests || 0), 0),
    lowMargeOffertes: lowMargeOffertes.map((o) => ({
      client: o.client_naam || 'klant',
      margePct: _calcMarge(o).margePct || 0,
    })),
    pipelineCount: openOffertes.length,
    pipelineHighestEuro: openOffertes.reduce((m: number, o) =>
      Math.max(m, calcLineTotals(o.items).totaal || (o.aantal_gasten || 0) * (o.basis_prijs_pp || 0)), 0),
    pipelineHighestClient: openOffertes
      .sort((a, b) =>
        (calcLineTotals(b.items).totaal || (b.aantal_gasten || 0) * (b.basis_prijs_pp || 0)) -
        (calcLineTotals(a.items).totaal || (a.aantal_gasten || 0) * (a.basis_prijs_pp || 0)),
      )[0]?.client_naam || null,
    oldestPipelineDays: openOffertes.reduce((m: number, o) => {
      if (!o.created_at) return m;
      return Math.max(m, Math.ceil((Date.now() - new Date(o.created_at).getTime()) / 86400000));
    }, 0),
    inactiveKlantenCount: klantenZonderRecentEvent.length,
    btwDaysUntil: btwDeadline?.daysUntil ?? null,
    avgMarge,
    haccpStatus: 'ok',
    curMonthLabel: MAANDEN_KORT?.[new Date().getMonth()] || '',
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [today, events, facturen, offertes, inventory, prepTasks, klanten, gerechtenData, btwDeadline?.daysUntil]);

  /* De briefing leunt op zeven bronnen die elk op een eigen moment binnenkomen.
     Zolang er nog één laadt, verandert de kandidatenlijst per render — en omdat
     CompactDagbriefing zijn cache-sleutel over die lijst hasht, miste de cache
     altijd en ging er bij élke dashboard-lading opnieuw een AI-call af (gemeten:
     4 per lading). Erger nog: de briefing adviseerde dan op halve data, dus twee
     keer kijken gaf twee verschillende adviezen over dezelfde situatie.
     Pas rekenen als alles binnen is. */
  const briefingBronnenGeladen =
    !ev.loading && !fac.loading && !off.loading && !inv.loading
    && !pt.loading && !kl.loading && !ger.loading;

  const briefingCandidates = useMemo(
    () => (briefingBronnenGeladen ? computeCandidates(briefingInput) : []),
    [briefingInput, briefingBronnenGeladen],
  );

  // ─── Taken uit de planning (voedt de takenlijst) ──────────────────────
  const timelineItems = useMemo(() => computeTimelineItems({
    verlopenFacturen: briefingInput.verlopenFacturen,
    verlopenTotaal,
    conceptFacturen: briefingInput.conceptFacturen,
    conflictsCount: briefingInput.conflicts,
    upcomingZonderPrep: upcomingZonderPrepMonth.slice(0, 8).map((e) => ({
      id: e.id,
      name: e.name || 'event',
      daysAway: e.date
        ? Math.max(0, Math.ceil((new Date(e.date).getTime() - new Date(today).getTime()) / 86400000))
        : 0,
    })),
    lowStockItems: briefingInput.lowStockItems,
    upcomingGuests: briefingInput.upcomingGuests,
    pipelineCount: briefingInput.pipelineCount,
    pipelineHighestEuro: briefingInput.pipelineHighestEuro,
    pipelineHighestClient: briefingInput.pipelineHighestClient,
    oldestPipelineDays: briefingInput.oldestPipelineDays,
    btwDaysUntil: briefingInput.btwDaysUntil,
    heroEvent: heroEvent ? { id: heroEvent.id, name: heroEvent.name, daysAway: heroEvent.daysAway } : null,
    unbookedReceiptsCount,
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [briefingInput, verlopenTotaal, upcomingZonderPrepMonth, heroEvent?.id, heroEvent?.daysAway, unbookedReceiptsCount]);

  /* ─── Eén takenlijst ────────────────────────────────────────────────────
     De drie briefings blijven de bron, maar komen samen op het scherm. Zie
     src/lib/today/taken-samenvoegen.ts voor waarom. */
  const takenUitShift: Taak[] = timelineItems.map((i) => ({
    id: 'shift-' + i.id,
    urgentie: (i.when === 'Vandaag' ? (i.tone === 'red' ? 'nu' : 'vandaag')
      : i.when === 'Morgen' ? 'vandaag'
      : i.when === 'Deze week' ? 'deze-week' : 'later') as TaakUrgentie,
    tijd: i.duration || '',
    titel: i.title,
    detail: i.body || '',
    actie: i.action || 'Open',
    href: i.href || '/',
    bron: 'shift',
  }));

  // ─── AttentionPanel items ─────────────────────────────────────────────
  // Pillar 4 Vandaag-hub: elke kaart heeft een query-param zodat de target-page
  // direct focust op het juiste item. Geen losse /conflicts route.
  const attentionItems: AttentionItem[] = [];

  /* Bestel-moment (Sam): vóór een event met een menu herinnert het systeem dat
     er besteld moet worden — "de administrator die vooruit denkt". Het heads-up-
     venster volgt de langste levertijd van je leveranciers (min. 8 dagen), zodat
     de melding nooit later komt dan de traagste leverancier nodig heeft. De
     precieze 'bestel vóór'-datum per leverancier staat op /inkoop (fix #3). */
  const maxLeadDays = leveranciers.reduce((mx, l) => {
    const v = Number((l as { lead_time_days?: number | null }).lead_time_days);
    return Number.isFinite(v) && v > mx ? v : mx;
  }, 0);
  const BESTEL_LEAD_DAYS = Math.max(8, maxLeadDays);
  const bestelEvents = events.filter((e) => {
    if (!e.date || e.date < today) return false;
    const st = (e.status as string) || '';
    if (st === 'geannuleerd' || st === 'cancelled') return false;
    const daysAway = Math.ceil((new Date(e.date).getTime() - new Date(today).getTime()) / 86400000);
    if (daysAway > BESTEL_LEAD_DAYS) return false;
    const m = (e as DbEvent & { menu?: unknown }).menu;
    const hasMenu = Array.isArray(m)
      ? m.length > 0
      : (!!m && typeof m === 'object' && Object.keys(m as object).length > 0);
    return hasMenu;
  }).sort((a, b) => (a.date || '').localeCompare(b.date || ''));
  if (bestelEvents.length > 0) {
    const first = bestelEvents[0];
    const firstDays = Math.max(0, Math.ceil((new Date(first.date).getTime() - new Date(today).getTime()) / 86400000));
    const dagLabel = firstDays === 0 ? 'vandaag' : firstDays === 1 ? 'morgen' : `over ${firstDays} dagen`;
    attentionItems.push({
      id: 'att-bestellen',
      severity: firstDays <= 4 ? 'high' : 'medium',
      icon: 'alert-triangle',
      title: `Bestellen voor ${bestelEvents.length} ${bestelEvents.length === 1 ? 'event' : 'events'}`,
      detail: `${first.name || first.client_naam || 'event'} ${dagLabel} (${first.guests || 0} gasten) — je bestellijst staat klaar.`,
      cta: 'Open bestellijst',
      href: '/inkoop',
    });
  }

  /* Besteld maar (nog) niet geleverd (fix #5): orders die verstuurd zijn — status
     'sent' betekent nog niet volledig ontvangen (markOrderReceived flipt naar
     'received') — terwijl hun leverwindow al (bijna) verstreken is. Veiligheidsnet:
     "je verwacht spullen voor een event dat eraan komt, maar het is nog niet binnen." */
  const overdueOrders = conceptOrders.filter((o) => {
    if (o.status !== 'sent' || !o.window_end) return false;
    const daysToWindow = Math.ceil((new Date(o.window_end).getTime() - new Date(today).getTime()) / 86400000);
    /* Ondergrens spiegelt de 30-daagse stale-guard van de demand-motor: een
       vergeten sent-order (window maanden terug) verdwijnt uit de alert i.p.v.
       eeuwig rood te blijven — consistent met hoe de vraagberekening 'm negeert. */
    return daysToWindow <= 2 && daysToWindow >= -30;
  });
  if (overdueOrders.length > 0) {
    attentionItems.push({
      id: 'att-onderweg-laat',
      severity: 'high',
      icon: 'alert-triangle',
      title: `${plural(overdueOrders.length, 'bestelling', 'bestellingen')} nog niet geleverd`,
      detail: 'Verstuurd, maar nog niet (volledig) ontvangen terwijl het event eraan komt — check bij de leverancier.',
      cta: 'Naar ontvangst',
      href: '/inkoop#onderweg',
    });
  }

  /* Lead Funnel: aanvragen die op opvolging wachten (nieuw/in_gesprek met
     verlopen follow_up_at, of > 2 dagen oud zonder opvolging). "Mis nooit een lead." */
  const nowMs = Date.now();
  const leadsFollowUp = (lds.data || []).filter((l) => {
    if (l.status !== 'nieuw' && l.status !== 'in_gesprek') return false;
    if (l.follow_up_at) return new Date(l.follow_up_at).getTime() <= nowMs;
    return nowMs - new Date(l.created_at).getTime() > 2 * 24 * 60 * 60 * 1000;
  });
  if (leadsFollowUp.length > 0) {
    attentionItems.push({
      id: 'att-leads',
      severity: 'medium',
      icon: 'clock',
      title: `${plural(leadsFollowUp.length, 'aanvraag', 'aanvragen')} wacht op opvolging`,
      detail: leadsFollowUp.slice(0, 3).map((l) => l.naam).join(' · '),
      cta: 'Open pijplijn',
      href: '/verkoop/leads',
    });
  }
  if (lowStockItems.length > 0) {
    /* Voorraad-signaal, GÉÉN tweede bestel-melding: bestellen is event-gedreven
       en leeft op /inkoop (att-bestellen). Dit is puur "je bent fysiek laag op X"
       — een inzicht, niet een order-actie. */
    attentionItems.push({
      id: 'att-stock',
      severity: 'medium',
      icon: 'alert-triangle',
      title: `${plural(lowStockItems.length, 'item', 'items')} onder minimum`,
      detail: `${lowStockItems.slice(0, 3).map((i) => i.naam).join(', ')} — tellen of bijwerken.`,
      cta: 'Bekijk voorraad',
      href: '/voorraad?filter=below_min',
    });
  }
  if (verlopenFacturen.length > 0) {
    const firstOverdueId = verlopenFacturen[0]?.id;
    attentionItems.push({
      id: 'att-overdue',
      severity: 'high',
      icon: 'mail-warning',
      title: `${plural(verlopenFacturen.length, 'factuur', 'facturen')} > 30 dagen`,
      detail: verlopenFacturen.slice(0, 2).map((f) =>
        `${f.client_naam || 'klant'} € ${Math.round(calcFactuurBedrag(f)).toLocaleString('nl-NL')}`,
      ).join(' · '),
      cta: 'Stuur herinnering',
      href: firstOverdueId ? `/facturen?overdue=1&focus=${firstOverdueId}` : '/facturen?overdue=1',
    });
  }
  if (lowMargeOffertes.length > 0) {
    const firstLowMargeId = lowMargeOffertes[0]?.id;
    attentionItems.push({
      id: 'att-marge',
      severity: 'medium',
      icon: 'percent',
      title: `${plural(lowMargeOffertes.length, 'offerte', 'offertes')} met lage marge`,
      detail: lowMargeOffertes.map((o) => `${o.client_naam || 'klant'}`).join(' · '),
      cta: 'Open offerte',
      href: firstLowMargeId ? `/offertes?filter=lowmargin&edit=${firstLowMargeId}` : '/offertes?filter=lowmargin',
    });
  }
  if (pendingSuggestions.length > 0) {
    attentionItems.push({
      id: 'att-sug',
      severity: 'low',
      icon: 'thermometer',
      title: `${pendingSuggestions.length} AI-suggesties open`,
      detail: 'Controleer en accepteer in agenda.',
      cta: 'Bekijk',
      href: '/agenda?suggestions=1',
    });
  }
  if (upcomingZonderMenukaart.length > 0) {
    // Sort op datum, pak het meest urgente (dichtsbij) event eerst
    const sortedByDate = [...upcomingZonderMenukaart].sort((a, b) => (a.date || '').localeCompare(b.date || ''));
    const first = sortedByDate[0];
    const firstOfferteId = (first as DbEvent & { offerte_id?: number }).offerte_id;
    const firstDaysAway = first.date
      ? Math.ceil((new Date(first.date).getTime() - new Date(today).getTime()) / 86400000)
      : 999;
    // Severity: ≤7 dagen = high, ≤21 dagen = medium, anders low
    const severity: AttentionSeverity =
      firstDaysAway <= 7 ? 'high' : firstDaysAway <= 21 ? 'medium' : 'low';
    const eventLabels = sortedByDate.slice(0, 3).map((e) => {
      const label = e.client_naam || e.name || 'event';
      const days = e.date
        ? Math.ceil((new Date(e.date).getTime() - new Date(today).getTime()) / 86400000)
        : null;
      return days !== null ? `${label} (${days === 0 ? 'vandaag' : days === 1 ? 'morgen' : days + 'd'})` : label;
    });
    attentionItems.push({
      id: 'att-menukaart',
      severity,
      icon: 'palette',
      title: `Menukaart-design ontbreekt voor ${upcomingZonderMenukaart.length} ${upcomingZonderMenukaart.length === 1 ? 'event' : 'events'}`,
      detail: eventLabels.join(' · ') + (upcomingZonderMenukaart.length > 3 ? ` +${upcomingZonderMenukaart.length - 3}` : ''),
      cta: 'Kies template',
      href: firstOfferteId ? `/offertes/${firstOfferteId}/menukaart-editor` : '/offertes',
    });
  }
  if (upcomingZonderOfferte.length > 0) {
    const sortedByDate = [...upcomingZonderOfferte].sort((a, b) => (a.date || '').localeCompare(b.date || ''));
    const first = sortedByDate[0];
    const firstDaysAway = first.date
      ? Math.ceil((new Date(first.date).getTime() - new Date(today).getTime()) / 86400000)
      : 999;
    const severity: AttentionSeverity =
      firstDaysAway <= 7 ? 'high' : firstDaysAway <= 21 ? 'medium' : 'low';
    attentionItems.push({
      id: 'att-no-offerte',
      severity,
      icon: 'palette',
      title: `${upcomingZonderOfferte.length} ${upcomingZonderOfferte.length === 1 ? 'event' : 'events'} zonder offerte`,
      detail: 'Koppel een offerte om de menukaart te kunnen designen.',
      cta: 'Maak offerte',
      href: '/offertes?new=1',
    });
  }
  // Pillar #4 cross-hub cascade: leverancier-prijsshift → marge_alerts op
  // open offertes. Engine: scanMargeAlerts() in src/lib/dal/margeAlerts.ts.
  if (margeAlerts.length > 0) {
    const worst = margeAlerts.reduce(function (a, b) {
      return Math.abs(Number(b.pct_change) || 0) > Math.abs(Number(a.pct_change) || 0) ? b : a;
    });
    const totalImpact = margeAlerts.reduce(function (s: number, a) {
      return s + (Number(a.total_marge_impact_eur) || 0);
    }, 0);
    const pct = Number(worst.pct_change) || 0;
    attentionItems.push({
      id: 'att-marge-alert',
      severity: Math.abs(pct) >= 10 ? 'high' : 'medium',
      icon: 'percent',
      title: `${margeAlerts.length} prijsshift${margeAlerts.length === 1 ? '' : 's'} raken open offertes`,
      detail: totalImpact !== 0
        ? `Marge-impact € ${Math.round(totalImpact).toLocaleString('nl-NL')} — top: ${pct > 0 ? '+' : ''}${formatPercent(pct)}.`
        : `Top-shift ${pct > 0 ? '+' : ''}${formatPercent(pct)}.`,
      cta: 'Bekijk impact',
      href: '/price-intelligence?filter=alerts',
    });
  }

  // Pre-mount loading
  if (!isMounted) {
    return <LoadingState label="Vandaag laden" />;
  }

  const takenUitAandacht: Taak[] = attentionItems.map((a) => ({
    id: 'att-' + a.id,
    urgentie: (a.severity === 'high' ? 'nu' : a.severity === 'medium' ? 'vandaag' : 'deze-week') as TaakUrgentie,
    tijd: '',
    titel: a.title,
    detail: a.detail,
    actie: a.cta,
    href: a.href,
    bron: 'aandacht',
  }));

  const takenUitDagbriefing: Taak[] = briefingCandidates.map((c) => ({
    id: 'brief-' + c.id,
    urgentie: (c.priority === 'critical' ? 'nu' : c.priority === 'today' ? 'vandaag' : 'deze-week') as TaakUrgentie,
    tijd: '',
    titel: c.fallbackText,
    detail: '',
    actie: 'Bekijk',
    href: c.href,
    bron: 'dagbriefing',
  }));

  /* Eigen bron 'winkel' met onderwerp wegzet:{order_id}: valt nooit samen met
     een bestel- of voorraadmelding (zie taken-samenvoegen.ts). */
  const takenUitWinkel: Taak[] = [...bestellingTaken(seintjeRijen, currentTime), ...wegzetTakenNaarTaken(wgz.data || [], currentTime)];

  const alleTaken = voegTakenSamen({
    dagbriefing: takenUitDagbriefing,
    aandacht: takenUitAandacht,
    shift: takenUitShift,
    winkel: takenUitWinkel,
    notitie: notitiesNaarTaken(notities.rijen, currentTime, notities.afvinken),
  });

  return (
    <div
      className="mobile-safe-bottom min-h-screen text-[var(--text)] selection:bg-[var(--color-accent-gold)]/30"
      style={{ background: 'var(--color-bg-primary)' }}
    >
      <PersonaQuiz />

      <header
        className="dashboard-header sticky top-0 z-40 backdrop-blur-xl"
        style={{
          background: 'color-mix(in srgb, var(--color-bg-primary) 80%, transparent)',
          borderBottom: '1px solid var(--color-bg-elevated)',
          paddingTop: 'env(safe-area-inset-top, 0px)',
        }}
      >
        <div className="dashboard-header__inner max-w-[1500px] mx-auto px-4 md:px-8 py-3 md:py-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            {/* w-12 ≈ 48px = ruimte voor hamburger (44px) + 4px gap; spacer verborgen op desktop ≥md */}
            <div className="w-12 shrink-0 sidebar-hidden-spacer" />
            <div className="relative sidebar-hidden-logo shrink-0">
              <div
                className="w-10 h-10 rounded-full flex items-center justify-center"
                style={{
                  background: 'linear-gradient(135deg, #222228, #111115)',
                  border: '1px solid var(--color-border-hover)',
                }}
              >
                <Flame className="w-5 h-5" style={{ color: 'var(--color-accent-gold)' }} />
              </div>
              <div
                className="absolute inset-0 rounded-full"
                style={{ background: 'rgba(196,163,90,.05)', filter: 'blur(8px)' }}
              />
            </div>
            <div className="sidebar-hidden-logo dashboard-header__title min-w-0">
              {/* Bedrijfsnaam staat boven (belangrijker voor operator), brand-mark eronder.
                  Op smal scherm krimpt de bedrijfsnaam mee zodat lange namen niet afkappen. */}
              <h1
                className="font-semibold truncate"
                style={{
                  color: 'var(--text)',
                  fontFamily: "var(--font-outfit), sans-serif",
                  fontSize: 'clamp(13px, 4vw, 15px)',
                  letterSpacing: '0.02em',
                }}
              >
                {brand?.bedrijfsnaam || 'Hop & Bites'}
              </h1>
              <p
                className="text-[9px] tracking-[0.2em] uppercase truncate"
                style={{ color: 'var(--muted)' }}
              >
                BBQ ARCHITECT
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 md:gap-3 shrink-0">
            <div className="dashboard-header__time ml-1 md:ml-2 text-right">
              <p
                className="text-[11px] md:text-[11px] font-medium capitalize whitespace-nowrap"
                style={{ color: 'var(--muted)' }}
              >
                <span className="hidden sm:inline">
                  {currentTime.toLocaleDateString('nl-NL', {
                    weekday: 'long',
                    day: 'numeric',
                    month: 'long',
                  })}
                </span>
                <span className="sm:hidden">
                  {currentTime.toLocaleDateString('nl-NL', {
                    day: 'numeric',
                    month: 'short',
                  })}
                </span>
              </p>
              <p
                className="text-[12px] md:text-[13px] font-light tabular-nums"
                style={{ color: 'var(--muted)' }}
              >
                {currentTime.toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' })}
              </p>
            </div>
          </div>
        </div>
      </header>

      <main className="max-w-[1500px] mx-auto px-4 md:px-8 py-6 md:py-10 dashboard-main">
        <style>{`.dashboard-main a, .dashboard-main a *, .dashboard-main button, .dashboard-main button * { text-decoration: none !important; }`}</style>

        {/* Top: greeting + nieuw-event CTA */}
        <div
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'space-between',
            gap: 12,
            marginBottom: 8,
            flexWrap: 'wrap',
          }}
        >
          <GreetingStrip
            greeting={greeting}
            brandName={brand?.bedrijfsnaam || 'Hop & Bites'}
            currentTime={currentTime}
            daysToNextEvent={heroEvent ? heroEvent.daysAway : null}
          />
          <div style={{ display: 'flex', gap: 8, flexShrink: 0, flexWrap: 'wrap', alignItems: 'center' }}>
            <VoorraadBel />
            <Link href="/administratie/rittenregistratie" className="btn btn-ghost" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <Car size={14} /> Rit registreren
            </Link>
            <button onClick={() => setWizardOpen(true)} className="btn btn-brand">
              <Plus size={14} /> Nieuw event
            </button>
          </div>
        </div>

        {/* Onboarding-checklist (auto-hide na voltooiing) */}
        <OnboardingChecklist data={onboardingData} />

        {/* ── 1. EventHero ── */}
        <EventHero
          event={heroEvent}
          onOpen={() => heroRow && setSelectedEvent(heroRow)}
          onNewEvent={() => setWizardOpen(true)}
        />

        {/* ── 2. AIQuickPrompts ── Pillar 2 Vandaag: context-aware prompts obv heroEvent */}
        {/* Wat er te doen is, staat boven de cijfers: je opent deze pagina om te
            weten wat je moet doen, niet om een grafiek te lezen. */}
        <div style={{ marginBottom: 18 }}>
          <TakenLijst
            taken={alleTaken}
            zichtbaar={6}
            allesTonen={alleTakenOpen}
            onMeer={function () { setAlleTakenOpen(true); }}
          />
        </div>

        <AIQuickPrompts onPrompt={setAiPrompt} heroEvent={heroEvent} />

        {/* Pillar #5 — Empty-state never blank. Voor een nieuwe tenant zonder
           events/offertes/klanten verbergen we lege grafieken, KPI's en de
           dagbriefing — die helpen pas zodra er data is. KPIStripEmpty geeft
           3 actie-tegels om mee te starten. */}
        {isFreshTenant ? (
          <KPIStripEmpty />
        ) : (
          <>
            {/* ── 3. BusinessCharts ── alleen tonen als er events zijn */}
            {events.length > 0 && (
              <BusinessCharts
                revenueMix={revenueMix}
                monthBuckets={monthBuckets}
                suppliers={supplierRows}
                monthLabel={MAANDEN_KORT?.[new Date().getMonth()] || ''}
                updatedAt={currentTime.toISOString()}
                onOpenFinancien={() => { window.location.href = '/financien'; }}
              />
            )}

            {/* ── 4. KPIStrip ── */}
            <KPIStrip kpis={kpis} updatedAt={currentTime.toISOString()} />

          </>
        )}

        <QuickActions />

        {/* De shift-briefing zat hier als derde lijst met dezelfde taken erin.
            Die items lopen nu mee in "Vandaag te doen" hierboven. */}

        <style>{`
          @media (max-width: 1024px) {
            .dagbrief-grid { grid-template-columns: 1fr !important; }
          }
        `}</style>
      </main>

      <AnimatePresence>
        {selectedEvent ? (
          <EventDetailDrawer event={selectedEvent} onClose={() => setSelectedEvent(null)} />
        ) : null}
      </AnimatePresence>

      {/* Pas mounten als hij open gaat: dicht vroeg hij toch al vijf hele
          tabellen op (instellingen, gerechten, gangen, offertes, voorraad). */}
      {wizardOpen && (
        <EventWizard
          isOpen={wizardOpen}
          onClose={() => setWizardOpen(false)}
          onComplete={() => ev.refetch?.()}
        />
      )}

      <AIPromptDrawer prompt={aiPrompt} onClose={() => setAiPrompt(null)} />
    </div>
  );
}

/** Drawer: details van een event */
function EventDetailDrawer({ event, onClose }: { event: DbEvent; onClose: () => void }) {
  const revenue = (event.guests || 0) * (event.ppp || 0);
  const days = Math.max(0, Math.ceil((new Date(event.date).getTime() - new Date().getTime()) / 86400000));
  const reduceMotion = useReducedMotion();
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.15 }}
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(0,0,0,.5)',
        zIndex: 1000,
        display: 'flex',
        justifyContent: 'flex-end',
      }}
      onClick={onClose}
    >
      <motion.div
        onClick={(e) => e.stopPropagation()}
        initial={reduceMotion ? false : { x: '100%' }}
        animate={{ x: 0 }}
        exit={reduceMotion ? undefined : { x: '100%' }}
        transition={{ type: 'spring', damping: 30, stiffness: 280 }}
        style={{
          width: 'min(560px, 100vw)',
          background: 'var(--bg)',
          borderLeft: '1px solid var(--border)',
          overflow: 'auto',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        <div
          style={{
            padding: '20px 24px',
            borderBottom: '1px solid var(--border)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-start',
          }}
        >
          <div>
            <div
              style={{
                fontSize: 10,
                textTransform: 'uppercase',
                letterSpacing: '.2em',
                color: 'var(--brand)',
                fontWeight: 700,
                marginBottom: 4,
              }}
            >
              Nog {plural(days, 'dag', 'dagen')}
            </div>
            <div
              style={{
                fontFamily: 'var(--font-artisan)',
                fontSize: 24,
                fontWeight: 600,
                color: 'var(--text)',
              }}
            >
              {event.name || 'Event'}
            </div>
            <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 2 }}>
              {event.location || 'Locatie nog niet ingesteld'}
            </div>
          </div>
          <button
            onClick={onClose}
            style={{
              background: 'transparent',
              border: 'none',
              color: 'var(--muted)',
              cursor: 'pointer',
              padding: 6,
            }}
          >
            <X size={18} />
          </button>
        </div>
        <div style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10 }}>
            <DrawerStat label="Datum" value={event.date} />
            <DrawerStat label="Gasten" value={`${event.guests || 0}p`} />
            <DrawerStat label="Status" value={event.status || 'nieuw'} />
          </div>
          <div
            style={{
              padding: 16,
              borderRadius: 'var(--radius-lg)',
              background: 'linear-gradient(135deg, rgba(255,191,0,.15), rgba(255,191,0,.05))',
              border: '1px solid var(--brand-tint-border)',
            }}
          >
            <div
              style={{
                fontSize: 10,
                textTransform: 'uppercase',
                letterSpacing: '.2em',
                color: 'var(--brand)',
                fontWeight: 700,
                marginBottom: 6,
              }}
            >
              Verwachte omzet
            </div>
            <div
              style={{
                fontSize: 28,
                fontFamily: 'var(--font-artisan)',
                fontWeight: 600,
                color: 'var(--brand)',
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              {new Intl.NumberFormat('nl-NL', { style: 'currency', currency: 'EUR' }).format(revenue)}
            </div>
            <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 4 }}>
              {event.guests || 0} gasten × {formatEur((event.ppp || 0))} per persoon
            </div>
          </div>
          {event.client_naam ? <DrawerStat label="Klant" value={event.client_naam} /> : null}
          <div style={{ display: 'flex', gap: 8 }}>
            <Link
              href={`/events/${event.id}/hub`}
              className="btn btn-brand"
              style={{ flex: 1, justifyContent: 'center' }}
            >
              Open event
            </Link>
            <Link
              href="/agenda"
              className="btn btn-ghost"
              style={{ flex: 1, justifyContent: 'center' }}
            >
              Naar agenda <ChevronRight size={14} />
            </Link>
          </div>
        </div>
      </motion.div>
    </motion.div>
  );
}

function DrawerStat({ label, value }: { label: string; value: string }) {
  return (
    <div
      style={{
        padding: 14,
        borderRadius: 'var(--radius-md)',
        background: 'var(--color-bg-deep)',
        border: '1px solid var(--card-solid)',
      }}
    >
      <div
        style={{
          fontSize: 10,
          textTransform: 'uppercase',
          letterSpacing: '.15em',
          color: 'var(--muted)',
          marginBottom: 4,
        }}
      >
        {label}
      </div>
      <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text)' }}>{value}</div>
    </div>
  );
}
