'use client';

/**
 * /logistiek — Dashboard Hub (Claude Design v2)
 *
 * Bouwt:
 *   - Op jouw tafel en de cijfers van deze week
 *   - Kaart per klus, met 6 voortgangsbalkjes per categorie
 *   - Rechts de eerdere voorstellen, alleen als die er zijn
 *
 * "Veldmodus openen" is de hoofdknop in de kop. Hij stond in een vaste balk
 * onderaan, bovenop de vraagbalk van het kantoor.
 *
 * Lege state: "Geen events deze week — zodra een offerte geaccepteerd is,
 * krijg je hier een AI-voorstel."
 */

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, ChevronRight, ClipboardCheck, LayoutDashboard, Sparkles, Smartphone, Truck, Calendar as CalendarIcon, Clock, CheckCircle2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useOrg } from '@/lib/OrgContext';
import { RequireTier } from '@/components/PaywallPrompt';
import { Werkblad, WerkbladKop, Tafel, Cijfers, Cijfer } from '@/components/werkblad/Werkblad';
import { LOGISTIEK_SECTIONS, type LogistiekCategory, type DbChecklistItem } from '@/lib/logistiek/sections';
import { AiProposalModalAutoOpen } from '@/components/logistiek/AiProposalModal';

interface EventRow {
    id: number;
    name: string | null;
    date: string | null;
    guests: number | null;
    location: string | null;
    client_naam: string | null;
    organization_id: string;
}

interface NotificationRow {
    id: string;
    type: string;
    title: string;
    body: string | null;
    link: string | null;
    metadata: Record<string, unknown>;
    read_at: string | null;
    dismissed_at: string | null;
    created_at: string;
}

interface EventWithChecklist extends EventRow {
    checks: DbChecklistItem[];
    aiPending: boolean;
}

const ISO_TODAY = () => new Date().toISOString().slice(0, 10);

function tBadge(daysLeft: number): { label: string; color: string } {
    if (daysLeft < 0) return { label: `T+${Math.abs(daysLeft)}`, color: '#a99d8a' };
    if (daysLeft === 0) return { label: 'T-0', color: '#22c55e' };
    if (daysLeft <= 2) return { label: `T-${daysLeft}`, color: '#f59e0b' };
    if (daysLeft <= 4) return { label: `T-${daysLeft}`, color: '#3b82f6' };
    return { label: `T-${daysLeft}`, color: '#a99d8a' };
}

function daysFromToday(dateStr: string | null): number {
    if (!dateStr) return 0;
    const ev = new Date(dateStr + 'T00:00:00');
    const now = new Date();
    now.setHours(0, 0, 0, 0);
    return Math.ceil((ev.getTime() - now.getTime()) / 86400000);
}

function eventDateLabel(d: string | null): string {
    if (!d) return '';
    const dt = new Date(d + 'T00:00:00');
    if (Number.isNaN(dt.getTime())) return d;
    return dt.toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' });
}

export default function LogistiekPage() {
    return (
        <RequireTier feature="logistiek">
            {/* Paginarand: de pagina heeft zelf geen zijmarge (stond tegen de zijbalk). */}
            <div className="pagina-rand"><LogistiekInner /></div>
        </RequireTier>
    );
}

function LogistiekInner() {
    const { orgId } = useOrg();
    const [events, setEvents] = useState<EventWithChecklist[]>([]);
    const [notifs, setNotifs] = useState<NotificationRow[]>([]);
    /* Eventdatum per voorstel, zodat een voorstel voor een voorbij event niet
       meer als openstaande taak leest. */
    const [eventDatums, setEventDatums] = useState<Map<number, string>>(new Map());
    const [loading, setLoading] = useState(true);
    const [busOk, setBusOk] = useState({ ready: 0, total: 0 });

    useEffect(() => {
        if (!orgId || !supabase) return;
        let cancelled = false;
        (async () => {
            setLoading(true);

            /* Pak de aankomende 30d aan events; 30d is bewust ruimer dan
               de "deze week"-KPI om Lars en Mathijs alvast vooruit te laten
               kijken voor planning. */
            const today = ISO_TODAY();
            const horizon = new Date();
            horizon.setDate(horizon.getDate() + 30);
            const horizonStr = horizon.toISOString().slice(0, 10);

            const { data: evRows } = await supabase
                .from('events')
                .select('id, name, date, guests, location, client_naam, organization_id, status')
                .eq('organization_id', orgId)
                .gte('date', today)
                .lte('date', horizonStr)
                .neq('status', 'completed')
                .order('date', { ascending: true });

            const eventList = (evRows ?? []) as EventRow[];
            const eventIds = eventList.map(e => e.id);

            /* Bulk-fetch alle checklist-items voor zichtbare events. */
            let allChecks: DbChecklistItem[] = [];
            if (eventIds.length > 0) {
                const { data: ck } = await supabase
                    .from('event_checklist_items')
                    .select('*')
                    .eq('organization_id', orgId)
                    .in('event_id', eventIds)
                    .order('sort_order', { ascending: true });
                allChecks = (ck ?? []) as DbChecklistItem[];
            }

            /* Recent AI-voorstel-historie via notifications. */
            const { data: nf } = await supabase
                .from('notifications')
                .select('*')
                .eq('organization_id', orgId)
                .eq('type', 'ai_proposal_ready')
                .order('created_at', { ascending: false })
                .limit(10);
            const notifList = (nf ?? []) as NotificationRow[];

            /* De events hierboven gaan alleen over de komende 30 dagen, maar de
               voorstel-historie loopt verder terug. Zonder de eventdatum kreeg
               een voorstel voor een event van drie weken geleden nog steeds
               "Wacht op review" — een taak die niet meer bestaat. Daarom hier de
               datums van precies die events erbij. */
            const voorstelEventIds = [...new Set(
                notifList
                    .map(n => (n.metadata as { event_id?: number } | null)?.event_id)
                    .filter((id): id is number => typeof id === 'number'),
            )];
            const datumPerEvent = new Map<number, string>();
            if (voorstelEventIds.length > 0) {
                const { data: evDates } = await supabase
                    .from('events')
                    .select('id, date')
                    .eq('organization_id', orgId)
                    .in('id', voorstelEventIds);
                for (const r of (evDates ?? []) as { id: number; date: string | null }[]) {
                    if (r.date) datumPerEvent.set(r.id, r.date);
                }
            }
            setEventDatums(datumPerEvent);

            /* Per event z'n checks koppelen + ai_pending-flag afleiden. */
            const eventsWithChecklist: EventWithChecklist[] = eventList.map(e => {
                const checks = allChecks.filter(c => c.event_id === e.id);
                return {
                    ...e,
                    checks,
                    aiPending: checks.some(c => c.ai_pending),
                };
            });

            /* Bus-check ready KPI: % events deze week met materieel volledig
               afgevinkt. "Klaar" = alle checks in 'materieel'-categorie zijn
               done. Events zonder materieel-checks tellen niet mee. */
            const oneWeek = new Date();
            oneWeek.setDate(oneWeek.getDate() + 7);
            const oneWeekStr = oneWeek.toISOString().slice(0, 10);
            const thisWeek = eventsWithChecklist.filter(e => e.date && e.date <= oneWeekStr);
            let ready = 0, total = 0;
            for (const e of thisWeek) {
                const matChecks = e.checks.filter(c => c.category === 'materieel');
                if (matChecks.length === 0) continue;
                total++;
                if (matChecks.every(c => c.done)) ready++;
            }
            if (cancelled) return;
            setBusOk({ ready, total });
            setEvents(eventsWithChecklist);
            setNotifs(notifList);
            setLoading(false);
        })();
        return () => { cancelled = true; };
    }, [orgId]);

    /* KPI's */
    const kpiEventsThisWeek = useMemo(() => {
        const oneWeek = new Date();
        oneWeek.setDate(oneWeek.getDate() + 7);
        const w = oneWeek.toISOString().slice(0, 10);
        return events.filter(e => e.date && e.date <= w);
    }, [events]);

    const kpiOpenToday = useMemo(() => {
        const today = ISO_TODAY();
        let count = 0;
        let eventCount = 0;
        for (const e of kpiEventsThisWeek) {
            const open = e.checks.filter(c => !c.done && !c.ai_pending);
            if (open.length > 0) eventCount++;
            const dl = daysFromToday(e.date);
            // tellen alle items met deadline_offset_hours die binnen 24u valt OF events met dl<=1
            if (dl <= 1) {
                count += open.length;
            } else {
                count += open.filter(c => (c.deadline_offset_hours ?? -9999) >= -24).length;
            }
        }
        return { count, eventCount };
    }, [kpiEventsThisWeek]);

    const metVoorstel = events.filter(e => e.aiPending);
    const klusNaam = (e: EventRow) => e.client_naam || e.name || `Klus #${e.id}`;

    return (
        <>
            <Werkblad>
            <WerkbladKop
                titel="Logistiek"
                zin="Alles mee naar de klus."
                actie={<Link href="/logistiek/field" className="btn btn-brand"><Smartphone size={14} /> Veldmodus openen</Link>}
                uitleg={{
                    intro: 'Per klus een lijst van wat er mee moet en wat er geregeld moet zijn.',
                    punten: [
                        { lead: '1.', text: 'Een offerte wordt geaccepteerd.' },
                        { lead: '2.', text: 'Er komt een voorstel voor de lijst klaar te staan.' },
                        { lead: '3.', text: 'Jij kijkt het per onderdeel na.' },
                        { lead: '4.', text: 'In de veldmodus vink je alles af, met grote knoppen en ook zonder internet.' },
                    ],
                }}
            />
            <Tafel laden={loading} taken={[
                metVoorstel.length > 0 && {
                    titel: `Bij ${metVoorstel.length} ${metVoorstel.length === 1 ? 'klus staat een voorstel' : 'klussen staan voorstellen'} klaar om na te kijken`,
                    sub: metVoorstel.slice(0, 3).map(klusNaam).join(', '),
                    href: `/logistiek?proposal=${metVoorstel[0].id}`,
                },
                kpiOpenToday.count > 0 && {
                    titel: `${kpiOpenToday.count} ${kpiOpenToday.count === 1 ? 'punt moet' : 'punten moeten'} vandaag nog afgevinkt`,
                    sub: `Bij ${kpiOpenToday.eventCount} ${kpiOpenToday.eventCount === 1 ? 'klus' : 'klussen'}`,
                    href: '/logistiek/field',
                },
            ]} />
            <Cijfers>
                <Cijfer kop="Klussen deze week" waarde={loading ? null : kpiEventsThisWeek.length} sub={`${kpiEventsThisWeek.filter(e => e.checks.length === 0 || !e.checks.every(c => c.done) || e.aiPending).length} nog niet klaar`} />
                <Cijfer kop="Bus klaar" waarde={loading || busOk.total === 0 ? null : `${busOk.ready} van ${busOk.total}`} sub={busOk.total === 0 ? 'nog geen lijst met materieel' : 'materieel helemaal afgevinkt'} />
            </Cijfers>

            <div className={notifs.length > 0 ? 'grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]' : undefined}>
                <div className="min-w-0">
                    {loading && (
                        <div className="rounded-2xl px-6 py-12 text-center" style={{ background: 'var(--card)', border: '1px solid var(--border)' }}>
                            <span className="text-[13px]" style={{ color: 'var(--muted)' }}>Events laden…</span>
                        </div>
                    )}

                    {!loading && events.length === 0 && (
                        <div className="rounded-2xl px-8 py-12 text-center"
                            style={{ background: 'var(--card)', border: '1px solid var(--border)' }}>
                            <div className="w-14 h-14 rounded-2xl mx-auto mb-4 grid place-items-center"
                                style={{ background: 'rgba(234,183,80,.08)', border: '1px solid rgba(234,183,80,.2)', color: 'var(--brand)' }}>
                                <CalendarIcon size={28} />
                            </div>
                            <div className="text-[16px] font-semibold mb-2">Geen klussen de komende 30 dagen</div>
                            <p className="text-[13px] mb-5 max-w-md mx-auto leading-relaxed" style={{ color: 'var(--muted)' }}>
                                Zodra een offerte geaccepteerd is, krijg je hier een AI-voorstel klaar.
                                Wil je vast handmatig planning maken? Maak eerst een event aan.
                            </p>
                            <Link href="/agenda" className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-[13px] font-bold"
                                style={{ background: 'var(--brand)', color: '#000' }}>
                                Naar agenda <ArrowRight size={14} />
                            </Link>
                        </div>
                    )}

                    {!loading && events.length > 0 && (
                        <div className="grid gap-3.5" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(380px, 100%), 1fr))' }}>
                            {events.map(ev => <EventTimelineCard key={ev.id} ev={ev} />)}
                        </div>
                    )}
                </div>

                {notifs.length > 0 && (
                    <aside className="hidden lg:block">
                        <h2 className="vd-blokkop">Eerdere voorstellen</h2>
                        {notifs.map(n => (
                            <NotifCard
                                key={n.id}
                                n={n}
                                eventDatum={eventDatums.get((n.metadata as { event_id?: number } | null)?.event_id ?? -1)}
                            />
                        ))}
                    </aside>
                )}
            </div>
            </Werkblad>

            {/* Auto-open modal when ?proposal=<event_id> in URL */}
            <AiProposalModalAutoOpen />
        </>
    );
}

/* ────────────────────────── Subcomponents ────────────────────────── */

function EventTimelineCard({ ev }: { ev: EventWithChecklist }) {
    const dl = daysFromToday(ev.date);
    const t = tBadge(dl);

    /* Tellers per categorie. */
    const grouped: Record<LogistiekCategory, DbChecklistItem[]> = {} as any;
    LOGISTIEK_SECTIONS.forEach(s => { grouped[s.id] = []; });
    ev.checks.forEach(c => { if (grouped[c.category]) grouped[c.category].push(c); });
    const totalDone = ev.checks.filter(c => c.done).length;
    const total = ev.checks.length;
    const allDone = total > 0 && totalDone === total;
    const pct = total === 0 ? 0 : Math.round((totalDone / total) * 100);
    const eventNaam = ev.client_naam || ev.name || `Event #${ev.id}`;

    return (
        <div className="rounded-2xl p-5 relative transition-shadow hover:shadow-lg"
            style={{ background: 'var(--card)', border: '1px solid var(--border)' }}>

            {/* Top row */}
            <div className="flex items-start gap-3 mb-4">
                <span
                    className="px-2.5 py-1 rounded-md text-[12px] font-bold leading-none whitespace-nowrap"
                    style={{ background: `${t.color}18`, color: t.color, border: `1px solid ${t.color}35`, fontFamily: 'var(--font-display)' }}
                >{t.label}</span>
                <div className="flex-1 min-w-0">
                    <div className="text-[15px] font-semibold truncate">{eventNaam}</div>
                    <div className="text-[12px] mt-0.5" style={{ color: 'var(--muted)' }}>
                        {ev.guests ?? 0} pax · {ev.location || 'locatie onbekend'} · {eventDateLabel(ev.date)}
                    </div>
                </div>
                {allDone && (
                    <span className="px-2 py-1 rounded-full text-[10px] font-semibold inline-flex items-center gap-1"
                        style={{ background: 'rgba(34,197,94,.12)', color: 'var(--green)', border: '1px solid rgba(34,197,94,.3)' }}>
                        <CheckCircle2 size={10} /> Klaar
                    </span>
                )}
                {ev.aiPending && !allDone && (
                    <span className="px-2 py-1 rounded-full text-[10px] font-semibold inline-flex items-center gap-1"
                        style={{ background: 'rgba(234,183,80,.12)', color: 'var(--brand)', border: '1px solid rgba(234,183,80,.3)' }}>
                        <Sparkles size={10} /> AI-voorstel klaar
                    </span>
                )}
            </div>

            {/* 6 Mini-bars */}
            <div className="grid grid-cols-6 gap-1.5">
                {LOGISTIEK_SECTIONS.map(s => {
                    const items = grouped[s.id];
                    const done = items.filter(c => c.done).length;
                    const sectionPct = items.length === 0 ? 0 : Math.round((done / items.length) * 100);
                    const sectionDone = items.length > 0 && done === items.length;
                    return (
                        <div key={s.id} className="flex flex-col items-center gap-1">
                            <span className="text-[10px]" style={{ color: sectionDone ? 'var(--green)' : 'var(--muted)', fontWeight: 600 }}>{s.emoji}</span>
                            <div className="w-full h-[3px] rounded-full overflow-hidden" style={{ background: 'rgba(130,130,130,.1)' }}>
                                <div style={{
                                    width: `${sectionPct}%`,
                                    height: '100%',
                                    background: sectionDone ? 'var(--green)' : 'var(--brand-gold)',
                                    transition: 'width .3s',
                                }} />
                            </div>
                            <span className="text-[8px]" style={{ color: 'var(--muted)', fontWeight: 600 }}>{sectionPct}%</span>
                        </div>
                    );
                })}
            </div>

            {/* Bottom row */}
            <div className="flex items-center justify-between mt-3.5 pt-3 border-t" style={{ borderColor: 'var(--border)' }}>
                <span className="text-[12px]" style={{ color: 'var(--muted)' }}>
                    {totalDone}/{total} checks {total > 0 ? `· ${pct}%` : '· nog leeg'}
                </span>
                {ev.aiPending ? (
                    <Link href={`/logistiek?proposal=${ev.id}`}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-[12px] font-semibold"
                        style={{ background: 'rgba(234,183,80,.06)', border: '1px solid rgba(234,183,80,.25)', color: 'var(--brand)' }}>
                        <Sparkles size={12} /> Bekijk AI-voorstel
                    </Link>
                ) : (
                    <Link href={`/events/${ev.id}/logistiek`}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-[12px] font-semibold"
                        style={{ background: 'rgba(234,183,80,.06)', border: '1px solid rgba(234,183,80,.25)', color: 'var(--brand)' }}>
                        Open checklist <ArrowRight size={12} />
                    </Link>
                )}
            </div>
        </div>
    );
}

function NotifCard({ n, eventDatum }: { n: NotificationRow; eventDatum?: string }) {
    const dt = new Date(n.created_at);
    const isToday = dt.toISOString().slice(0, 10) === ISO_TODAY();
    const tijd = dt.toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' });
    const dag = isToday ? 'Vandaag' : dt.toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' });
    const dismissed = !!n.dismissed_at;
    /* Het event is geweest en niemand heeft het voorstel opgepakt. Dat is geen
       openstaande taak meer; zo laten we het ook lezen. */
    const verlopen = !dismissed && !!eventDatum && eventDatum < ISO_TODAY();
    const eventId = (n.metadata as any)?.event_id;
    return (
        <div className="rounded-xl px-4 py-3 mb-2 relative overflow-hidden"
            style={{ background: 'var(--card)', border: '1px solid var(--border)' }}>
            <div className="flex items-center gap-2 mb-1.5">
                <Sparkles size={12} style={{ color: 'var(--brand)' }} />
                <span className="text-[12px] font-semibold flex-1 truncate">{n.title}</span>
                <span className="text-[10px]" style={{ color: 'var(--muted)' }}>{tijd}</span>
            </div>
            <div className="flex items-center gap-1.5 mb-1.5">
                {dismissed ? (
                    <span className="px-1.5 py-0.5 rounded-full text-[9px] font-semibold inline-flex items-center gap-1"
                        style={{ background: 'rgba(34,197,94,.12)', color: 'var(--green)', border: '1px solid rgba(34,197,94,.3)' }}>
                        <CheckCircle2 size={9} /> Afgehandeld
                    </span>
                ) : verlopen ? (
                    <span className="px-1.5 py-0.5 rounded-full text-[9px] font-semibold inline-flex items-center gap-1"
                        style={{ background: 'rgba(130,130,130,.10)', color: 'var(--muted)', border: '1px solid rgba(130,130,130,.22)' }}>
                        <Clock size={9} /> Event geweest
                    </span>
                ) : (
                    <span className="px-1.5 py-0.5 rounded-full text-[9px] font-semibold inline-flex items-center gap-1"
                        style={{ background: 'rgba(234,183,80,.12)', color: 'var(--brand)', border: '1px solid rgba(234,183,80,.3)' }}>
                        <Clock size={9} /> Wacht op review
                    </span>
                )}
                <span className="text-[10px]" style={{ color: 'var(--muted)' }}>{dag}</span>
            </div>
            {!dismissed && !verlopen && eventId && (
                <Link href={`/logistiek?proposal=${eventId}`}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold"
                    style={{ color: 'var(--brand)' }}>
                    Bekijken <ArrowRight size={11} />
                </Link>
            )}
            {(dismissed || verlopen) && eventId && (
                <Link href={`/events/${eventId}/logistiek`}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold"
                    style={{ color: 'var(--muted)' }}>
                    Bekijk event <ArrowRight size={11} />
                </Link>
            )}
        </div>
    );
}

