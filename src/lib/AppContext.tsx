'use client';
// ─── Global App Context (org-scoped) ────────────────────────────────────────

import { createContext, useContext, useState, useEffect, useCallback, useRef, type ReactNode } from 'react';
import { supabase } from '@/lib/supabase';
import { useOrg } from '@/lib/OrgContext';
import type { DbEvent, Offerte, InventoryItem, Factuur, Notification, KPIs, AppContextValue } from '@/types';
import { isVervallen } from '@/lib/factuurStatus';
import { whenIdle } from '@/lib/whenIdle';
import { LIVE_TABELLEN } from '@/lib/toestel';

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
    const { orgId } = useOrg();
    const [upcomingEvents, setUpcomingEvents] = useState<DbEvent[]>([]);
    const [activeOffertes, setActiveOffertes] = useState<Offerte[]>([]);
    const [lowStockItems, setLowStockItems] = useState<InventoryItem[]>([]);
    const [openFacturen, setOpenFacturen] = useState<Factuur[]>([]);
    const [notifications, setNotifications] = useState<Notification[]>([]);
    const [loaded, setLoaded] = useState(false);
    const notifIdRef = useRef(0);

    const loadGlobalData = useCallback(async function () {
        if (!supabase || !orgId) return;
        const today = new Date().toISOString().slice(0, 10);

        const [evRes, offRes, invRes, facRes] = await Promise.all([
            supabase.from('events').select('id,name,date,guests,status,client_naam,location').eq('organization_id', orgId).gte('date', today).order('date').limit(10),
            supabase.from('offertes').select('id,nummer,status,client_naam,datum,aantal_gasten,basis_prijs_pp,items,korting,event_id,geldig_tot').eq('organization_id', orgId).in('status', ['concept', 'geaccepteerd', 'verzonden']).order('datum', { ascending: false }).limit(20),
            supabase.from('inventory').select('id,naam,current_stock,min_stock,unit').eq('organization_id', orgId),
            /* Oudste vervaldatum eerst: zonder volgorde gaf limit(10) een
               willekeurige greep, en kon de teller voor achterstallige
               facturen er net de verkeerde tien uitpikken. */
            supabase.from('facturen').select('id,nummer,status,client_naam,vervaldatum,items').eq('organization_id', orgId).in('status', ['concept', 'verzonden', 'verlopen']).order('vervaldatum', { ascending: true, nullsFirst: false }).limit(10),
        ]);

        setUpcomingEvents((evRes.data || []) as DbEvent[]);
        setActiveOffertes((offRes.data || []) as Offerte[]);

        const inv = (invRes.data || []) as InventoryItem[];
        setLowStockItems(inv.filter(function (i) { return i.current_stock <= i.min_stock; }));
        setOpenFacturen((facRes.data || []) as Factuur[]);
        setLoaded(true);
    }, [orgId]);

    /* Tellers en meldingen zijn bijzaak: eerst krijgt de pagina zelf de lijn
       naar de database, dan pas deze vier vragen. Ze gingen tegelijk met de
       vragen van de pagina de deur uit en vertraagden die (meting 2026-10-20). */
    useEffect(function () {
        if (!orgId) return;
        return whenIdle(loadGlobalData);
    }, [orgId, loadGlobalData]);

    /* Alleen tabellen waar de database een seintje van geeft (lib/toestel.ts). Zonder rem deed iedere losse
       wijziging meteen een volledige loadGlobalData() — vier queries. Bij een
       bulk-actie (voorraad-import, een offerte met veel regels) leverde dat
       honderden refetches achter elkaar op, en dat is precies wanneer de app
       toch al druk is. We wachten nu tot het 400 ms stil is en halen dan één
       keer op. Voor een enkele wijziging is dat onmerkbaar. */
    useEffect(function () {
        if (!supabase || !orgId) return;

        let debounce: ReturnType<typeof setTimeout> | null = null;
        function scheduleReload() {
            if (debounce) clearTimeout(debounce);
            debounce = setTimeout(function () {
                debounce = null;
                loadGlobalData();
            }, 400);
        }

        /* prep_tasks stond hier ook, maar wordt hierboven niet opgehaald —
           elke wijziging daar herlaadde de vier tabellen voor niets. */
        const tables = ['events', 'offertes', 'facturen', 'inventory'].filter(function (t) { return LIVE_TABELLEN.has(t); });
        const channels = tables.map(function (table) {
            return supabase
                .channel('global_rt_' + table + '_' + orgId.slice(0, 8))
                .on('postgres_changes', {
                    event: '*',
                    schema: 'public',
                    table: table,
                    filter: 'organization_id=eq.' + orgId,
                }, scheduleReload)
                .subscribe();
        });

        return function () {
            if (debounce) clearTimeout(debounce);
            channels.forEach(function (ch) { supabase!.removeChannel(ch); });
        };
    }, [orgId, loadGlobalData]);

    const pushNotification = useCallback(function (message: string, type?: string, duration?: number): number {
        const notifType = (type || 'info') as Notification['type'];
        const notifDuration = duration || 4000;
        const id = ++notifIdRef.current;
        setNotifications(function (prev) {
            return prev.concat([{ id, message, type: notifType }]);
        });
        setTimeout(function () {
            setNotifications(function (prev) { return prev.filter(function (n) { return n.id !== id; }); });
        }, notifDuration);
        return id;
    }, []);

    const dismissNotification = useCallback(function (id: number) {
        setNotifications(function (prev) { return prev.filter(function (n) { return n.id !== id; }); });
    }, []);

    // ── Proactieve Notificaties ──
    const checkedRef = useRef(false);
    useEffect(function () {
        if (!loaded || checkedRef.current) return;
        checkedRef.current = true;

        const today = new Date().toISOString().slice(0, 10);
        const in3Days = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);

        const soonEvents = upcomingEvents.filter(function (e) { return e.date >= today && e.date <= in3Days && e.status === 'confirmed'; });
        soonEvents.forEach(function (ev) {
            const daysUntil = Math.ceil((new Date(ev.date).getTime() - Date.now()) / 86400000);
            const label = daysUntil === 0 ? 'Vandaag' : daysUntil === 1 ? 'Morgen' : 'Over ' + daysUntil + ' dagen';
            pushNotification(label + ': ' + ev.name + ' (' + ev.guests + ' gasten)', 'warning', 8000);
        });

        const verlopenOffertes = activeOffertes.filter(function (o) {
            return (o.status === 'concept' || o.status === 'verzonden') && o.geldig_tot && o.geldig_tot < today;
        });
        if (verlopenOffertes.length > 0) {
            pushNotification(verlopenOffertes.length + ' offerte(s) verlopen — controleer of klant heeft gereageerd', 'warning', 8000);
        }

        const overdueFacturen = openFacturen.filter(function (f) {
            return isVervallen(f, today);
        });
        if (overdueFacturen.length > 0) {
            pushNotification(overdueFacturen.length + ' factuur/facturen over vervaldatum — neem actie', 'error', 8000);
        }

        if (lowStockItems.length > 0) {
            pushNotification(lowStockItems.length + ' item(s) onder minimum voorraad', 'warning', 6000);
        }
    }, [loaded, upcomingEvents, activeOffertes, openFacturen, lowStockItems, pushNotification]);

    // Badge counts for sidebar nav items
    const today2 = new Date().toISOString().slice(0, 10);
    const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
    const badges: Record<string, number> = {};
    if (lowStockItems.length > 0) badges['/voorraad'] = lowStockItems.length;
    const verlopenOff = activeOffertes.filter(function (o) { return (o.status === 'concept' || o.status === 'verzonden') && o.geldig_tot && o.geldig_tot <= today2; });
    if (verlopenOff.length > 0) badges['/offertes'] = verlopenOff.length;
    const overdueF = openFacturen.filter(function (f) { return f.vervaldatum && f.vervaldatum < today2; });
    if (overdueF.length > 0) badges['/facturen'] = overdueF.length;
    const soonEv = upcomingEvents.filter(function (e) { return e.date >= today2 && e.date <= tomorrow && e.status === 'confirmed'; });
    if (soonEv.length > 0) badges['/events'] = soonEv.length;

    const kpis: KPIs = {
        actieveOffertes: activeOffertes.length,
        aankomendEvents: upcomingEvents.length,
        wachtOpAkkoord: activeOffertes.filter(function (o) { return o.status === 'concept' || o.status === 'verzonden'; }).length,
        totaalOffertesExBtw: activeOffertes.reduce(function (sum, o) {
            let items = o.items as unknown;
            if (typeof items === 'string') { try { items = JSON.parse(items); } catch { items = []; } }
            const sub = (Array.isArray(items) ? items : []).reduce(function (s: number, i: Record<string, unknown>) { return s + (parseFloat(String(i.prijs || 0)) * parseFloat(String(i.qty || 1))); }, 0);
            const kor = parseFloat(String(o.korting || 0));
            return sum + Math.max(0, sub - kor);
        }, 0),
        lowStock: lowStockItems.length,
        openFacturen: openFacturen.length,
    };

    return (
        <AppContext.Provider value={{
            upcomingEvents,
            activeOffertes,
            lowStockItems,
            openFacturen,
            notifications,
            kpis,
            badges,
            loaded,
            refetch: loadGlobalData,
            pushNotification,
            dismissNotification,
        }}>
            {children}
        </AppContext.Provider>
    );
}

export function useApp(): AppContextValue {
    const ctx = useContext(AppContext);
    if (!ctx) {
        return {
            upcomingEvents: [],
            activeOffertes: [],
            lowStockItems: [],
            openFacturen: [],
            notifications: [],
            kpis: { actieveOffertes: 0, aankomendEvents: 0, wachtOpAkkoord: 0, totaalOffertesExBtw: 0, lowStock: 0, openFacturen: 0 },
            badges: {},
            loaded: false,
            refetch: function () { },
            pushNotification: function () { return 0; },
            dismissNotification: function () { },
        };
    }
    return ctx;
}
