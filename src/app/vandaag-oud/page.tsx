'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { Plus } from 'lucide-react';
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
import VoorraadBel from '@/components/voorraad/VoorraadBel';
import type { EventHeroEvent } from '@/components/dashboard/today/EventHero';
import { KlusBlok, MailBlok, SouschefBlok, StatBlok, type Klus } from '@/components/dashboard/today/Blokken';
import Button from '@/components/Button';
import { useVandaagCijfers } from '@/lib/today/useVandaagCijfers';
import '@/styles/blokken.css';
import AttentionPanel, { type AttentionItem, type AttentionSeverity } from '@/components/dashboard/today/AttentionPanel';
import TakenLijst from '@/components/dashboard/today/TakenLijst';
import { voegTakenSamen, type Taak, type TaakUrgentie } from '@/lib/today/taken-samenvoegen';
import { wegzetTakenNaarTaken } from '@/lib/today/wegzet-taken';
import { notitiesNaarTaken } from '@/lib/today/notitie-taken';
import { useOpenNotities } from '@/lib/today/useOpenNotities';
import { bestellingTaken } from '@/lib/today/bestelling-taken';
import { useBestellingSeintje } from '@/lib/today/useBestellingSeintje';

// Today-data helpers
import { isOpenstaand, isVervallen } from '@/lib/factuurStatus';
import { computeTimelineItems } from '@/lib/today/timeline-items';
import { computeCandidates, type BriefingInput } from '@/lib/today-briefing-rules';
import { formatEur, formatEurInt, formatPercent } from '@/lib/format';

/* De uitgebreide Vandaag van vóór 11 december 2026: de hele takenlijst uit alle
   bronnen. De startpagina (src/app/(start)/page.tsx) toont alleen omzet, prio, planning
   en de souschef en vraagt daarom veel minder op; dit scherm is de plek voor
   wie alles onder elkaar wil zien. */
export default function VandaagUitgebreid() {
  const { user } = useAuth();
  const cijfers = useVandaagCijfers();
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

  const voornaam = String((user as { user_metadata?: { name?: string } } | null)?.user_metadata?.name ?? '').trim().split(/\s+/)[0] || null;
  const datumLabel = currentTime.toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long' });
  const klus: Klus | null = heroEvent && heroRow ? {
    id: heroRow.id,
    naam: heroEvent.name,
    datum: heroEvent.date,
    dagenWeg: heroEvent.daysAway,
    gasten: heroEvent.guests,
    plek: heroEvent.location,
    klant: heroRow.client_naam || null,
  } : null;
  const euro = (o: { cents: number } | null) => (o ? formatEurInt(o.cents / 100) : null);

  return (
    <div className="mobile-safe-bottom min-h-screen" style={{ background: 'var(--bg)', color: 'var(--text)' }}>
      <PersonaQuiz />

      <main className="vd max-w-[1500px] mx-auto px-4 md:px-8 py-6 md:py-10 dashboard-main" style={{ paddingTop: 'max(env(safe-area-inset-top, 0px), 24px)' }}>
        <div className="vd-kop">
          <div>
            <div className="vd-datum">{datumLabel}</div>
            <h1 className="vd-titel">Hele takenlijst</h1>
            <p className="vd-zin">
              {alleTaken.length === 0
                ? 'Niets open vandaag.'
                : `${alleTaken.length} ${alleTaken.length === 1 ? 'ding vraagt' : 'dingen vragen'} vandaag om jou.`}
            </p>
          </div>
          <div className="vd-acties">
            <VoorraadBel />
            <Button variant="ghost" onClick={() => setWizardOpen(true)}>
              <Plus size={14} /> Nieuw event
            </Button>
          </div>
        </div>

        {/* Onboarding-checklist (auto-hide na voltooiing) */}
        <OnboardingChecklist data={onboardingData} />

        <div className="vd-raster">
          {/* Wat er te doen is staat linksboven: daarvoor open je deze pagina. */}
          <div className="vd-8 vd-zuil">
            <TakenLijst
              taken={alleTaken}
              zichtbaar={6}
              allesTonen={alleTakenOpen}
              onMeer={function () { setAlleTakenOpen(true); }}
            />
          </div>
          <MailBlok mail={cijfers.mail} geladen={cijfers.geladen} />

          <StatBlok
            kop="Webshop · 30 dagen"
            waarde={euro(cijfers.webshop)}
            sub={cijfers.webshop ? `${cijfers.webshop.aantal} ${cijfers.webshop.aantal === 1 ? 'bestelling' : 'bestellingen'} betaald` : 'Nog niet geladen'}
            href="/verkoop/webshop"
          />
          <StatBlok
            kop="Toonbank · 7 dagen"
            waarde={euro(cijfers.toonbank)}
            sub={cijfers.toonbank ? `${cijfers.toonbank.aantal} ${cijfers.toonbank.aantal === 1 ? 'bon' : 'bonnen'}` : 'Nog niet geladen'}
            href="/winkel"
          />
          <StatBlok
            kop="Bonnen te boeken"
            waarde={String(unbookedReceiptsCount)}
            sub={unbookedReceiptsCount === 0 ? 'Alles verwerkt' : 'Wacht op verwerking'}
            href="/bonnen"
            let={unbookedReceiptsCount > 5}
          />
          <StatBlok
            kop="Open facturen"
            waarde={formatEurInt(openFacturenBedrag)}
            sub={`${openFacturen.length} ${openFacturen.length === 1 ? 'factuur' : 'facturen'}${verlopenFacturen.length > 0 ? ` · ${verlopenFacturen.length} te laat` : ''}`}
            href="/facturen"
            let={verlopenFacturen.length > 0}
          />

          <KlusBlok klus={klus} onNieuw={() => setWizardOpen(true)} />
          <SouschefBlok />
        </div>
      </main>

      {/* Pas mounten als hij open gaat: dicht vroeg hij toch al vijf hele
          tabellen op (instellingen, gerechten, gangen, offertes, voorraad). */}
      {wizardOpen && (
        <EventWizard
          isOpen={wizardOpen}
          onClose={() => setWizardOpen(false)}
          onComplete={() => ev.refetch?.()}
        />
      )}

    </div>
  );
}

