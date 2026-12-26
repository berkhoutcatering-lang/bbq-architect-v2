/* eslint-disable @typescript-eslint/no-explicit-any */
'use client';
import { useState, useMemo, useEffect } from 'react';
import Link from 'next/link';
import { useSearchParams, useRouter } from 'next/navigation';
import { useSupabase, useSettings } from '@/lib/useSupabase';
import { fmt, MAANDEN_KORT } from '@/lib/utils';
import {
    BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell,
    ComposedChart, Line, PieChart, Pie, Legend,
} from 'recharts';
import EmptyState from '@/components/EmptyState';
import ErrorCard from '@/components/ErrorCard';
import { LoadingState } from '@/components/LoadingState';
import PageSection from '@/components/PageSection';
import MetallicCard from '@/components/MetallicCard';
import Button from '@/components/Button';
import { Werkblad, WerkbladKop, Cijfers, Cijfer, Melding, Tabs } from '@/components/werkblad/Werkblad';
import {
    BarChart3, Calculator, ChevronLeft, ChevronRight, Coins,
    PieChart as PieChartIcon, Receipt as ReceiptIcon,
    Star, Truck, Users,
} from 'lucide-react';
import type { Offerte, Gerecht, InventoryItem, TimeLog, Factuur, Event as DbEvent, Bon } from '@/types';
import { calcDishCostPP } from '@/lib/costCalculations';
import { dienstUren, vergetenKlokken } from '@/lib/diensturen';
import { computeResultatenrekening, computeBalans } from '@/lib/financeAnalytics';
import FinanceSummaryStrip from './FinanceSummaryStrip';
import KiaScenarioModal from '@/components/finance-copilot/KiaScenarioModal';
import DashboardTab from './tabs/DashboardTab';
import CashflowTab from './tabs/CashflowTab';
import AangifteTab from './tabs/AangifteTab';
import BankTab from './tabs/BankTab';
import { ResultaatKaart, VermogenKaart } from './sections/ResultaatKaarten';
import AgingPanel from './sections/AgingPanel';
import ConcentrationBanner from './sections/ConcentrationBanner';
import { metKassabonnen } from '@/lib/factuurBijKassabon';
import { EERSTE_OMZETJAAR, btwPerTarief } from '@/lib/jaaromzet';
import type { JaarOmzet } from '@/lib/haalJaaromzet';
import { useJaaromzet } from '@/lib/useJaaromzet';
import { isOpenstaand } from '@/lib/factuurStatus';
import { formatPercent } from '@/lib/format';

export interface Leverancier { id: number; naam: string; type?: string }

type Tab = 'dashboard' | 'wv' | 'uitgaven' | 'btw' | 'aangifte' | 'bank' | 'cashflow' | 'clients';
const TAB_LABELS: Record<Tab, string> = {
    dashboard: 'Dashboard',
    wv: 'Winst & verlies',
    uitgaven: 'Uitgaven',
    btw: 'BTW',
    aangifte: 'Aangifte',
    bank: 'Bank',
    cashflow: 'Cashflow',
    clients: 'Top klanten',
};
const TAB_ORDER: Tab[] = ['dashboard', 'wv', 'uitgaven', 'btw', 'aangifte', 'bank', 'cashflow', 'clients'];

const VALID_TABS: Tab[] = ['dashboard', 'wv', 'uitgaven', 'btw', 'aangifte', 'bank', 'cashflow', 'clients'];
/** Op de plek van een grafiek zolang de omzet er niet is: een lijn op nul zou ook een getal zijn. */
const leegGrafiek = { margin: 0, padding: 16, fontSize: 13, color: 'var(--muted)' } as const;

/** Tabbladen die over één jaar gaan en dus een jaarkiezer hebben. */
const JAAR_TABS: Tab[] = ['dashboard', 'wv', 'uitgaven', 'btw'];
function parseTab(value: string | null): Tab {
    if (value && (VALID_TABS as string[]).includes(value)) return value as Tab;
    return 'dashboard';
}

/* P0.31 — FinancienClient is de Client-body, prerender via `<page.tsx>`
   Server Component. Initial-data uit Server prefetch landt als props zodat
   first-paint geen lege state toont. Realtime updates blijven via
   `useSupabase` (hook gebruikt de initial-data als defaultVal en doet
   daarna een refetch met realtime-subscriber). */
export interface FinancienInitial {
    offertes?: Offerte[];
    facturen?: Factuur[];
    events?: DbEvent[];
    bonnen?: Bon[];
    leveranciers?: Leverancier[];
    gerechten?: Gerecht[];
    inventory?: InventoryItem[];
    timeLogs?: TimeLog[];
    /** Kassa en webshop van dit jaar. Leeg = niet gelukt; het scherm haalt hem dan zelf op. */
    omzet?: JaarOmzet | null;
}

export default function FinancienClient({ initial }: { initial?: FinancienInitial }) {
    const router = useRouter();
    const searchParams = useSearchParams();
    const tabParam = searchParams.get('tab');
    const [tab, setTab] = useState<Tab>(parseTab(tabParam));

    // Sync URL ↔ state
    useEffect(() => {
        setTab(parseTab(searchParams.get('tab')));
    }, [searchParams]);

    function selectTab(t: Tab) {
        setTab(t);
        const params = new URLSearchParams(searchParams.toString());
        if (t === 'dashboard') params.delete('tab'); else params.set('tab', t);
        const qs = params.toString();
        router.replace(qs ? `/financien?${qs}` : '/financien', { scroll: false });
    }

    /* Data sources — alle tabs delen deze. Initial-data uit Server Component
       voorkomt empty-state flash bij first paint; useSupabase met
       skipInitialFetch slaat de duplicate client-fetch over zodra Server-data
       beschikbaar is. Realtime subscription blijft actief voor live updates. */
    const skipFetch = { skipInitialFetch: !!initial };
    const { data: offertes, loading: offertesLoading, error: offertesError, refetch: refetchOffertes } = useSupabase<Offerte>('offertes', initial?.offertes ?? [], skipFetch);
    const { data: facturen, loading: facturenLoading, error: facturenError, refetch: refetchFacturen } = useSupabase<Factuur>('facturen', initial?.facturen ?? [], { skipInitialFetch: !!initial?.facturen });
    const { data: events, error: eventsError } = useSupabase<DbEvent>('events', initial?.events ?? [], skipFetch);
    const { data: bonnen, loading: bonnenLoading, error: bonnenError, refetch: refetchBonnen } = useSupabase<Bon>('bonnen', initial?.bonnen ?? [], { skipInitialFetch: !!initial?.bonnen });
    const { data: leveranciers, error: leveranciersError } = useSupabase<Leverancier>('leveranciers', initial?.leveranciers ?? [], skipFetch);
    const { data: gerechtenData, error: gerechtenError } = useSupabase<Gerecht>('gerechten', initial?.gerechten ?? [], skipFetch);
    const { data: inventoryData, error: inventoryError } = useSupabase<InventoryItem>('inventory', initial?.inventory ?? [], skipFetch);
    const { data: urenLogs, error: urenError } = useSupabase<TimeLog>('time_logs', initial?.timeLogs ?? [], skipFetch);

    /* Aggregate fetch-error voor financiën: als één van de 8 queries faalde
       EN er staat geen data, toon ErrorCard met aggregate-bron. Voor stale-
       data scenario blijft de pagina renderen — losse cards mogen zelf hun
       error tonen als ze leeg zijn (verdere uitrol in Bundel 6c). */
    const anyError = offertesError || facturenError || eventsError || bonnenError
        || leveranciersError || gerechtenError || inventoryError || urenError;
    const hasAnyData = offertes.length > 0 || facturen.length > 0 || events.length > 0
        || bonnen.length > 0 || leveranciers.length > 0 || gerechtenData.length > 0
        || inventoryData.length > 0 || urenLogs.length > 0;
    const { settings } = useSettings();

    const ditJaar = new Date().getFullYear();
    const [selectedYear, setSelectedYear] = useState(ditJaar);
    /* Kassa en webshop: zonder die twee is "omzet" alleen wat er gefactureerd is. */
    const { data: jaarOmzet, fout: omzetFout, opnieuw: omzetOpnieuw } = useJaaromzet(selectedYear, initial?.omzet);
    /* Ontbreekt één bron, dan blijft het bedrag leeg: omzet zonder facturen of kosten zonder bonnen is een half bedrag. */
    const facturenWeg = !!facturenError && facturen.length === 0;
    const bonnenWeg = !!bonnenError && bonnen.length === 0;
    const nietTeLezen = [omzetFout && 'kassa of webshop', facturenWeg && 'facturen', bonnenWeg && 'inkoopbonnen'].filter((x): x is string => !!x);
    const allesOpnieuw = () => { if (omzetFout) omzetOpnieuw(); if (facturenWeg) refetchFacturen(); if (bonnenWeg) refetchBonnen(); };
    const wacht = nietTeLezen.length ? 'Niet te lezen' : 'Laden…';

    /* Bucket J — Finance Copilot state */
    const [kiaModalOpen, setKiaModalOpen] = useState(false);
    const [kiaInitialAmount, setKiaInitialAmount] = useState(0);

    function handleSummaryChipClick(chip: { action: 'kia_modal' | 'send_bookkeeper' | 'chat'; prompt: string }) {
        if (chip.action === 'kia_modal') {
            // Calculeer huidige investering uit bonnen met WAfsInv code (kosten >€450 inventaris).
            // Fallback: alle bonnen >€450 wanneer rgs_code nog niet gezet is.
            const ytdInv = bonnen
                .filter((b: any) => {
                    if (b.rgs_code === 'WAfsInv') return true;
                    if (!b.rgs_code && Number(b.totaal_bedrag) > 450) return true;
                    return false;
                })
                .filter((b: any) => (b.datum || '').startsWith(String(selectedYear)))
                .reduce((sum: number, b: any) => sum + (Number(b.totaal_bedrag) || 0), 0);
            setKiaInitialAmount(Math.round(ytdInv));
            setKiaModalOpen(true);
            return;
        }
        if (chip.action === 'send_bookkeeper') {
            // Voor v1: link naar boekhouder-page met prefill-prompt in URL
            router.push('/geld/boekhouder?from=finance_copilot');
            return;
        }
        // chat: dispatch custom event zodat de globale ChatPanel opent met de prompt
        if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('open-chat-panel', { detail: { prompt: chip.prompt, page: '/financien' } }));
        }
    }

    async function handleSendScenarioToBookkeeper(_scenario: unknown) {
        // KIA-scenario doorsturen — voor v1 redirect naar boekhouder-page met prefill
        router.push('/geld/boekhouder?from=finance_copilot&intent=kia_scenario');
        setKiaModalOpen(false);
    }

    /* P0.34 — labor-rate komt uit settings.accounting_config (per-tenant
       configureerbaar via /instellingen/integraties/accounting). Bestaande
       time_logs met uurtarief_snapshot blijven leidend; nieuwe / lege logs
       vallen terug op deze default. */
    const LABOR_COST_PER_HOUR = (() => {
        const cfg = (settings as any)?.accounting_config;
        const v = cfg && typeof cfg === 'object' ? Number(cfg.labor_cost_per_hour) : NaN;
        return Number.isFinite(v) && v > 0 ? v : 35.00;
    })();

    /* ── Wat er te verwachten was: GEACCEPTEERDE offertes + gewerkte uren. Dit is geen omzet. ── */
    const forecast = useMemo(function () {
        const monthsMap: Record<string, any> = {};
        for (let i = 1; i <= 12; i++) {
            const mStr = String(i).padStart(2, '0');
            monthsMap[mStr] = {
                omzet: 0, foodcost: 0, laborHours: 0, laborCost: 0, offerteCount: 0,
            };
        }

        const validOffertes = offertes.filter((o: any) => ['goedgekeurd', 'geaccepteerd', 'voltooid'].includes(o.status || '') && (o.datum || '').startsWith(String(selectedYear)));
        validOffertes.forEach(function (offerte: any) {
            const mStr = offerte.datum.split('-')[1];
            if (!monthsMap[mStr]) return;
            const gasten = offerte.aantal_gasten || (offerte.items && offerte.items[0] ? offerte.items[0].qty : 0) || 0;
            const prijsPP = offerte.basis_prijs_pp || 0;
            const vk = (Array.isArray(offerte.vaste_kosten) ? offerte.vaste_kosten : []).reduce((s: number, k: any) => s + (parseFloat(k.bedrag) || 0), 0);
            const omzet = (gasten * prijsPP) + vk;
            let foodcostTotaal = 0;
            // menu_selectie kan drie shapes hebben in de praktijk:
            //  - legacy array van objects: [{gerecht_naam}, ...]
            //  - object met arrays van objects: {voorgerecht: [{gerecht_naam}, ...]}
            //  - object met arrays van strings: {voorgerecht: ["Pinsa", "Carpaccio"]}  ← huidig in productie-DB
            // De laatste vorm wordt gebruikt door zowel handmatige selectie als AI Wizard.
            const ms = offerte.menu_selectie;
            const menuOpties: any[] = Array.isArray(ms)
                ? ms
                : (ms && typeof ms === 'object' ? Object.values(ms).flat() : []);
            menuOpties.forEach(function (sel: any) {
                const naam = typeof sel === 'string'
                    ? sel
                    : (sel && (sel.gerecht_naam || sel.naam)) || '';
                if (naam) {
                    foodcostTotaal += calcDishCostPP(gerechtenData as any[], inventoryData as any, naam) * gasten;
                }
            });
            monthsMap[mStr].omzet += omzet;
            monthsMap[mStr].foodcost += foodcostTotaal;
            monthsMap[mStr].offerteCount += 1;
        });

        const completedLogs = urenLogs.filter((l: any) => (l.status === 'completed' || l.status === 'signed') && (l.start_time || '').startsWith(String(selectedYear)));
        completedLogs.forEach(function (log: any) {
            const hours = dienstUren(log);
            const mStr = String(new Date(log.start_time).getMonth() + 1).padStart(2, '0');
            if (monthsMap[mStr]) {
                // Gebruik per-log uurtarief_snapshot (team-uren systeem). Bestaande
                // logs zonder snapshot vallen terug op LABOR_COST_PER_HOUR default.
                const rate = typeof log.uurtarief_snapshot === 'number' && log.uurtarief_snapshot > 0
                    ? log.uurtarief_snapshot
                    : LABOR_COST_PER_HOUR;
                monthsMap[mStr].laborHours += hours;
                monthsMap[mStr].laborCost += (hours * rate);
            }
        });

        const months = Object.keys(monthsMap).sort().map((k) => monthsMap[k]);
        return {
            months,
            totalFoodcost: months.reduce((s, m) => s + m.foodcost, 0),
            totalLabor: months.reduce((s, m) => s + m.laborCost, 0),
        };
    }, [offertes, gerechtenData, inventoryData, urenLogs, selectedYear, LABOR_COST_PER_HOUR]);
    const vergeten = useMemo(() => vergetenKlokken(urenLogs.filter((l) => (l.start_time || '').startsWith(String(selectedYear)))).length, [urenLogs, selectedYear]);

    const bonnenJaar = useMemo(() => bonnen.filter((b) => (b.datum || '').startsWith(`${selectedYear}-`)), [bonnen, selectedYear]);

    /* ── Realisatie-data: facturen (alle jaren) + de bonnen van het gekozen jaar ── */
    const realisatie = useMemo(function () {
        const statusKleuren: Record<string, string> = { betaald: 'var(--green)', verzonden: 'var(--brand)', concept: 'var(--muted)', vervallen: 'var(--red)' };
        const statusLabels: Record<string, string> = { betaald: 'Betaald', verzonden: 'Verzonden', concept: 'Concept', vervallen: 'Vervallen' };
        const betaald = facturen.filter(function (f) { return f.status === 'betaald'; });
        const open = facturen.filter(isOpenstaand);

        let omzet = 0;
        betaald.forEach(function (f) { (f.items || []).forEach(function (item: any) { omzet += (item.qty || 0) * (item.prijs || 0); }); });
        let openstaand = 0;
        open.forEach(function (f) { (f.items || []).forEach(function (item: any) { openstaand += (item.qty || 0) * (item.prijs || 0); }); });
        let prognose = 0;
        events.forEach(function (e) { if (e.status === 'confirmed' || e.status === 'optie') prognose += (e.guests || 0) * (e.ppp || 0); });

        const statusCounts: Record<string, number> = {};
        facturen.forEach(function (f) { const s = f.status || 'onbekend'; statusCounts[s] = (statusCounts[s] || 0) + 1; });
        const statusPieData = Object.keys(statusCounts).map(function (s) {
            return { name: statusLabels[s] || s, value: statusCounts[s], color: statusKleuren[s] || 'var(--purple)' };
        }).filter(function (d) { return d.value > 0; });

        const clientTotals: Record<string, number> = {};
        betaald.forEach(function (f) {
            const naam = f.client_naam || 'Onbekend';
            if (!clientTotals[naam]) clientTotals[naam] = 0;
            (f.items || []).forEach(function (item: any) { clientTotals[naam] += (item.qty || 0) * (item.prijs || 0); });
        });
        const topClients = Object.keys(clientTotals).map(function (naam) { return { naam, omzet: clientTotals[naam] }; }).sort(function (a, b) { return b.omzet - a.omzet; }).slice(0, 5);

        let totaalUitgaven = 0, voorbelastingLaag = 0, voorbelastingHoog = 0;
        const expensesPerSupplierMap: Record<string, { naam: string; totaal: number; bonCount: number }> = {};
        const supplierNameById: Record<number, string> = {};
        for (const l of leveranciers) supplierNameById[l.id] = l.naam;

        bonnenJaar.forEach(function (b) {
            const totaal = Number(b.totaal_bedrag) || 0;
            totaalUitgaven += totaal;
            voorbelastingLaag += Number(b.btw_laag_bedrag) || 0;
            voorbelastingHoog += Number(b.btw_hoog_bedrag) || 0;
            const supplierKey = b.leverancier_id ? supplierNameById[b.leverancier_id] || b.winkel : (b.winkel || 'Onbekend');
            if (!expensesPerSupplierMap[supplierKey]) expensesPerSupplierMap[supplierKey] = { naam: supplierKey, totaal: 0, bonCount: 0 };
            expensesPerSupplierMap[supplierKey].totaal += totaal;
            expensesPerSupplierMap[supplierKey].bonCount += 1;
        });
        const expensesPerSupplier = Object.values(expensesPerSupplierMap).sort(function (a, b) { return b.totaal - a.totaal; }).slice(0, 8);
        const totaalVoorbelasting = voorbelastingLaag + voorbelastingHoog;

        return {
            betaald: omzet, openstaand, prognose, statusPieData, topClients,
            betaaldCount: betaald.length, openCount: open.length,
            totaalUitgaven, totaalVoorbelasting, voorbelastingLaag,
            voorbelastingHoog, expensesPerSupplier,
        };
    }, [facturen, events, bonnenJaar, leveranciers]);

    /* Resultatenrekening (echte W&V): kassa, webshop en facturen excl BTW − kosten excl BTW.
       Leeg zolang de kassa er niet is: een half bedrag is geen omzet. */
    /* Een factuur bij een kassabon telt al via de kassa. */
    const omzetFacturen = useMemo(() => metKassabonnen(facturen as any[], jaarOmzet?.kassabonnen), [facturen, jaarOmzet]);
    const rekening = useMemo(
        () => computeResultatenrekening(omzetFacturen, bonnen as any, selectedYear, jaarOmzet?.verkoop),
        [omzetFacturen, bonnen, selectedYear, jaarOmzet],
    );
    const compleet = !!jaarOmzet && !facturenWeg && !bonnenWeg && !bonnenLoading;
    const resultaat = compleet ? rekening : null;
    /* Omzet kennen we ook als alleen de inkoopbonnen ontbreken. */
    const omzetBron = jaarOmzet && !facturenWeg ? rekening.omzet_bron : null;
    const balans = useMemo(
        () => (compleet && jaarOmzet ? computeBalans(omzetFacturen, bonnen as any, selectedYear, jaarOmzet.verkoop) : null),
        [omzetFacturen, bonnen, selectedYear, jaarOmzet, compleet],
    );
    const omzetPerMaand = useMemo(() => {
        const maanden = resultaat?.per_maand ?? [];
        return MAANDEN_KORT.map((naam, i) => ({
            naam,
            omzet: Math.round(maanden[i]?.omzet ?? 0),
            uitgaven: Math.round(maanden[i]?.kosten ?? 0),
            cumulatief: Math.round(maanden.slice(0, i + 1).reduce((s, m) => s + m.omzet, 0)),
        }));
    }, [resultaat]);
    const btwJaar = useMemo(() => {
        const tarieven = jaarOmzet ? btwPerTarief(omzetFacturen, jaarOmzet.verkoop, selectedYear) : [];
        const teDragen = tarieven.reduce((s, r) => s + r.btw, 0);
        return { tarieven, teDragen, saldo: teDragen - realisatie.totaalVoorbelasting };
    }, [omzetFacturen, realisatie.totaalVoorbelasting, selectedYear, jaarOmzet]);
    const zonderDatum = bonnen.filter((b) => !b.datum).length;
    const zonderDatumTekst = zonderDatum > 0 ? ` ${zonderDatum === 1 ? 'Eén bon heeft' : `${zonderDatum} bonnen hebben`} geen datum en ${zonderDatum === 1 ? 'telt' : 'tellen'} daarom in geen enkel jaar mee.` : '';

    if (offertesLoading || facturenLoading) {
        return <LoadingState label="Financiën laden" />;
    }

    const noData = selectedYear === ditJaar && resultaat?.omzet === 0 && offertes.length === 0 && urenLogs.length === 0 && facturen.length === 0 && bonnen.length === 0;

    /* Bundel 6b — fetch-error prioriteit boven empty-state. Onderscheid:
         - error + geen data anywhere = ErrorCard met retry
         - geen error + geen data = EmptyState (nieuwe-tenant-flow)
       Voorheen toonde nieuwe-tenant-EmptyState ook bij API-down — verwarrend
       want het lijkt alsof er "nog niets is" terwijl het in feite een
       connectivity-issue is. */
    if (anyError && !hasAnyData) {
        return (
            <Werkblad>
                <WerkbladKop titel="Financiën" />
                <ErrorCard
                    title="Financiële data kon niet worden geladen"
                    message="Een of meerdere bronnen (offertes, facturen, voorraad...) waren niet bereikbaar. Probeer opnieuw."
                    retry={refetchOffertes}
                    details={anyError}
                />
            </Werkblad>
        );
    }
    if (noData) {
        return (
            <Werkblad>
                <WerkbladKop titel="Financiën" />
                <EmptyState page="/financien" />
            </Werkblad>
        );
    }

    return (
        <Werkblad>
            <WerkbladKop
                titel="Financiën"
                acties={JAAR_TABS.includes(tab) ? (
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        <Button variant="ghost" size="sm" icon={<ChevronLeft size={14} />} disabled={selectedYear <= EERSTE_OMZETJAAR} onClick={() => setSelectedYear(selectedYear - 1)} aria-label="Vorig jaar" style={{ minWidth: 44 }} />
                        <span style={{ fontWeight: 700, fontSize: 14, fontVariantNumeric: 'tabular-nums', minWidth: 48, textAlign: 'center' }}>{selectedYear}</span>
                        <Button variant="ghost" size="sm" icon={<ChevronRight size={14} />} onClick={() => setSelectedYear(selectedYear + 1)} aria-label="Volgend jaar" style={{ minWidth: 44 }} />
                    </div>
                ) : undefined}
                uitleg={{
                    intro: 'Winst en verlies uit je kassa, webshop, facturen en bonnen.',
                    punten: [
                        { lead: 'Omzet', text: 'staat hier zonder btw: kassa, webshop en verstuurde facturen samen, net als in de btw-aangifte. De voordeur noemt de omzet van de winkel mét btw.' },
                        { lead: 'Jaar wisselen', text: 'doe je met de pijltjes naast de titel, op Dashboard, Winst & verlies, Uitgaven en BTW.' },
                        { lead: 'Tabbladen', text: 'Dashboard voor de grote lijn, Uitgaven en BTW voor de details van de boekhouder.' },
                        { lead: 'Top klanten', text: 'laat zien wie het meeste oplevert.' },
                    ],
                }}
            />

            {/* Bucket J — Finance Copilot Summary Strip (sticky, dismissable) */}
            <FinanceSummaryStrip onChipClick={handleSummaryChipClick} />

            {nietTeLezen.length > 0 && (
                <Melding actie={<Button variant="ghost" size="sm" onClick={allesOpnieuw}>Opnieuw</Button>}>
                    Nu niet helemaal te lezen: {nietTeLezen.join(', ')}. Bedragen die daarvan afhangen blijven leeg.
                </Melding>
            )}

            <Tabs
                label="Onderdelen van Financiën"
                actief={tab}
                onKies={selectTab}
                opties={TAB_ORDER.map((t) => ({ id: t, label: TAB_LABELS[t] }))}
            />

            {/* ── DASHBOARD: hoe staat het jaar ervoor ── */}
            {tab === 'dashboard' && (
                <DashboardTab
                    jaar={selectedYear}
                    resultaat={resultaat}
                    omzet={omzetBron}
                    kosten={bonnenWeg || bonnenLoading ? null : { bedrag: rekening.kosten_totaal, aantal: rekening.kosten_bonnen }}
                    wacht={wacht}
                    verwacht={{ maanden: forecast.months, foodcost: forecast.totalFoodcost, uren: forecast.totalLabor }}
                    openstaand={facturenWeg ? null : { bedrag: realisatie.openstaand, aantal: realisatie.openCount }}
                    bonnenZonderCategorie={bonnenJaar.filter((b) => !(b as { rgs_code?: string | null }).rgs_code).length}
                    vergetenKlokken={vergeten}
                />
            )}

            {/* ── WINST & VERLIES: wat er echt binnenkwam en uitging ── */}
            {tab === 'wv' && (
                <PageSection>
                    {resultaat && balans ? (
                        <>
                            <ResultaatKaart resultaat={resultaat} jaar={selectedYear} noot={zonderDatumTekst} />
                            <VermogenKaart balans={balans} jaar={selectedYear} />
                        </>
                    ) : <p role="status" style={{ color: 'var(--muted)', fontSize: 13 }}>{wacht}</p>}

                    <div style={{ marginTop: 16 }}>
                        <Cijfers>
                            <Cijfer kop="Betaalde facturen" waarde={facturenWeg ? null : fmt(realisatie.betaald)} sub={facturenWeg ? wacht : `${realisatie.betaaldCount} facturen`} />
                            <Cijfer kop="Openstaand" waarde={facturenWeg ? null : fmt(realisatie.openstaand)} sub={facturenWeg ? wacht : `${realisatie.openCount} facturen`} href="/facturen" />
                            <Cijfer kop="Prognose (events)" waarde={fmt(realisatie.prognose)} sub={`${events.length} events`} />
                            <Cijfer
                                kop="Betaald ratio"
                                waarde={realisatie.betaald + realisatie.openstaand > 0 ? Math.round((realisatie.betaald / (realisatie.betaald + realisatie.openstaand)) * 100) + '%' : null}
                                sub={`${facturen.length} facturen totaal`}
                            />
                        </Cijfers>
                    </div>

                    <div className="analytics-grid">
                        <MetallicCard hover={false}>
                            <div className="panel-head">
                                <h3 style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                    <BarChart3 size={12} style={{ color: 'var(--brand)' }} /> Maandomzet & Cumulatief · {selectedYear}
                                </h3>
                                <span style={{ fontSize: 12, color: 'var(--muted)' }}>kassa, webshop en facturen, zonder btw</span>
                            </div>
                            <div className="panel-body" style={{ height: 200, marginTop: 12 }}>
                                {!resultaat ? <p style={leegGrafiek}>{wacht}</p> : <ResponsiveContainer width="100%" height="100%" minWidth={100} minHeight={100}>
                                    <ComposedChart data={omzetPerMaand} margin={{ top: 4, right: 8, left: -20, bottom: 0 }} barCategoryGap="30%">
                                        <XAxis dataKey="naam" tick={{ fill: 'var(--zinc)', fontSize: 10 }} axisLine={false} tickLine={false} />
                                        <YAxis yAxisId="left" tick={{ fill: 'var(--zinc)', fontSize: 9 }} axisLine={false} tickLine={false} tickFormatter={(v: number) => v >= 1000 ? '€' + Math.round(v / 1000) + 'k' : '€' + v} />
                                        <YAxis yAxisId="right" orientation="right" tick={{ fill: 'var(--zinc)', fontSize: 9 }} axisLine={false} tickLine={false} tickFormatter={(v: number) => v >= 1000 ? '€' + Math.round(v / 1000) + 'k' : '€' + v} />
                                        <Tooltip formatter={(v: number, name: string) => ['€' + v.toLocaleString('nl-NL'), name === 'omzet' ? 'Maandomzet' : 'Cumulatief']} contentStyle={{ background: 'var(--card-solid)', border: '1px solid var(--border)', color: 'var(--text)', borderRadius: 8, fontSize: 11 }} cursor={{ fill: 'rgba(234,183,80,.06)' }} />
                                        <Bar yAxisId="left" dataKey="omzet" radius={[4, 4, 0, 0]}>
                                            {omzetPerMaand.map((d, i) => <Cell key={i} fill={d.omzet > 0 ? 'var(--brand)' : '#2b2722'} />)}
                                        </Bar>
                                        <Line yAxisId="right" type="monotone" dataKey="cumulatief" stroke="var(--purple)" strokeWidth={2} dot={false} />
                                    </ComposedChart>
                                </ResponsiveContainer>}
                            </div>
                        </MetallicCard>

                        {realisatie.statusPieData.length > 0 && (
                            <MetallicCard hover={false}>
                                <div className="panel-head">
                                    <h3 style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                        <PieChartIcon size={12} style={{ color: 'var(--purple)' }} /> Facturen Status
                                    </h3>
                                    <span style={{ fontSize: 12, color: 'var(--muted)' }}>{facturen.length} totaal</span>
                                </div>
                                <div style={{ height: 200, marginTop: 12 }}>
                                    <ResponsiveContainer width="100%" height="100%" minWidth={100} minHeight={100}>
                                        <PieChart>
                                            <Pie data={realisatie.statusPieData} dataKey="value" cx="45%" cy="50%" innerRadius={45} outerRadius={70} paddingAngle={3}>
                                                {realisatie.statusPieData.map((entry, i) => <Cell key={i} fill={entry.color} />)}
                                            </Pie>
                                            <Tooltip formatter={(v: number, n: string) => [v + ' facturen', n]} contentStyle={{ background: 'var(--card-solid)', border: '1px solid var(--border)', color: 'var(--text)', borderRadius: 8, fontSize: 11 }} />
                                            <Legend iconSize={8} wrapperStyle={{ fontSize: 10, color: 'var(--zinc)' }} />
                                        </PieChart>
                                    </ResponsiveContainer>
                                </div>
                            </MetallicCard>
                        )}
                    </div>

                    {/* Pillar #2 — Aging + DSO panel */}
                    <AgingPanel facturen={facturen as any} />
                </PageSection>
            )}

            {/* ── UITGAVEN: bonnen + leveranciers ── */}
            {tab === 'uitgaven' && (
                <PageSection>
                    <Cijfers>
                        <Cijfer kop="Totale uitgaven" waarde={fmt(realisatie.totaalUitgaven)} sub={`${bonnenJaar.length} ${bonnenJaar.length === 1 ? 'bon' : 'bonnen'} in ${selectedYear}, met btw`} />
                        <Cijfer kop="Voorbelasting BTW" waarde={fmt(realisatie.totaalVoorbelasting)} sub="terug te vragen" />
                        <Cijfer kop="Voorbelasting 9%" waarde={fmt(realisatie.voorbelastingLaag)} sub="food/dranken" />
                        <Cijfer kop="Voorbelasting 21%" waarde={fmt(realisatie.voorbelastingHoog)} sub="non-food" />
                    </Cijfers>
                    {zonderDatum > 0 && <Melding actie={<Link href="/archief">Naar de bonnen</Link>}>{zonderDatumTekst.trim()}</Melding>}

                    <MetallicCard hover={false}>
                        <div className="panel-head">
                            <h3 style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                <BarChart3 size={12} /> Omzet vs Uitgaven · {selectedYear}
                            </h3>
                            <span style={{ fontSize: 12, color: 'var(--muted)' }}>per maand, zonder btw</span>
                        </div>
                        <div style={{ height: 280, padding: '16px 8px' }}>
                            {!resultaat ? <p style={leegGrafiek}>{wacht}</p> : <ResponsiveContainer width="100%" height="100%" minWidth={100} minHeight={100}>
                                <BarChart data={omzetPerMaand} margin={{ top: 4, right: 16, left: 0, bottom: 4 }}>
                                    <XAxis dataKey="naam" tick={{ fill: 'var(--zinc)', fontSize: 10 }} axisLine={false} tickLine={false} />
                                    <YAxis tick={{ fill: 'var(--zinc)', fontSize: 10 }} axisLine={false} tickLine={false} tickFormatter={(v: number) => v >= 1000 ? '€' + Math.round(v / 1000) + 'k' : '€' + v} />
                                    <Tooltip formatter={(v: number) => '€' + v.toLocaleString('nl-NL')} contentStyle={{ background: 'var(--card-solid)', border: '1px solid var(--border)', color: 'var(--text)', borderRadius: 8, fontSize: 11 }} />
                                    <Legend iconSize={8} wrapperStyle={{ fontSize: 10, color: 'var(--zinc)' }} />
                                    <Bar dataKey="omzet" name="Omzet" fill="var(--brand)" radius={[4, 4, 0, 0]} />
                                    <Bar dataKey="uitgaven" name="Uitgaven" fill="var(--red)" radius={[4, 4, 0, 0]} />
                                </BarChart>
                            </ResponsiveContainer>}
                        </div>
                    </MetallicCard>

                    <MetallicCard hover={false} className="mt-4">
                        <div className="panel-head">
                            <h3 style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                <Truck size={12} style={{ color: 'var(--brand)' }} /> Top leveranciers · uitgaven
                            </h3>
                            <span style={{ fontSize: 12, color: 'var(--muted)' }}>{realisatie.expensesPerSupplier.length} leveranciers</span>
                        </div>
                        {realisatie.expensesPerSupplier.length === 0 && (
                            <div className="empty-state"><ReceiptIcon size={14} /><p>Geen bonnen in {selectedYear}. Scan een bon op de Inkoop-pagina.</p></div>
                        )}
                        {realisatie.expensesPerSupplier.length > 0 && (
                            <div style={{ padding: '8px 16px 16px' }}>
                                {realisatie.expensesPerSupplier.map(function (s, i) {
                                    const pct = realisatie.totaalUitgaven > 0 ? (s.totaal / realisatie.totaalUitgaven) * 100 : 0;
                                    return (
                                        <div key={s.naam} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 0', borderBottom: '1px solid var(--border)' }}>
                                            <span style={{ fontSize: 12, fontWeight: 900, color: 'var(--brand)', width: 20 }}>#{i + 1}</span>
                                            <div style={{ flex: 1 }}>
                                                <div style={{ fontSize: 13, fontWeight: 600 }}>{s.naam}</div>
                                                <div style={{ fontSize: 11, color: 'var(--muted)' }}>{s.bonCount} {s.bonCount === 1 ? 'bon' : 'bonnen'} · {formatPercent(pct)} van uitgaven</div>
                                            </div>
                                            <span style={{ fontSize: 14, fontWeight: 700, color: 'var(--red)' }}>−{fmt(s.totaal)}</span>
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </MetallicCard>
                </PageSection>
            )}

            {/* ── BTW: te dragen + voorbelasting + saldo ── */}
            {tab === 'btw' && (
                <PageSection>
                    <MetallicCard hover={false} className="mt-4">
                        <div className="panel-head"><h3>BTW Overzicht · {selectedYear}</h3></div>
                        <div className="panel-body">
                            {btwJaar.tarieven.length === 0 && <div className="empty-state"><Calculator size={14} /><p>{jaarOmzet ? 'Geen BTW data beschikbaar' : wacht}</p></div>}
                            <div className="tbl-wrap">
                                <table className="tbl">
                                    <thead><tr><th colSpan={4} style={{ paddingTop: 4, color: 'var(--brand)', fontSize: 13, fontWeight: 600, textTransform: 'none', letterSpacing: 0 }}>Te dragen BTW (kassa, webshop en facturen)</th></tr></thead>
                                    <thead><tr><th>BTW %</th><th style={{ textAlign: 'right' }}>Netto Omzet</th><th style={{ textAlign: 'right' }}>BTW Bedrag</th><th style={{ textAlign: 'right' }}>Bruto</th></tr></thead>
                                    <tbody>
                                        {btwJaar.tarieven.map((r) => (
                                            <tr key={String(r.pct)}>
                                                <td><span className="pill pill-blue">{r.pct === null ? 'Geen tarief' : `${r.pct}%`}</span></td>
                                                <td style={{ textAlign: 'right' }}>{fmt(r.netto)}</td>
                                                <td style={{ textAlign: 'right' }}>{fmt(r.btw)}</td>
                                                <td style={{ textAlign: 'right', fontWeight: 600 }}>{fmt(r.netto + r.btw)}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                    <thead><tr><th colSpan={4} style={{ paddingTop: 16, color: 'var(--green)', fontSize: 13, fontWeight: 600, textTransform: 'none', letterSpacing: 0 }}>Voorbelasting (uit bonnen — terug te vragen)</th></tr></thead>
                                    <tbody>
                                        <tr><td><span className="pill" style={{ background: 'rgba(34,197,94,.12)', color: 'var(--green)' }}>9%</span></td><td colSpan={2} style={{ textAlign: 'right', color: 'var(--muted)' }}>food/dranken</td><td style={{ textAlign: 'right', fontWeight: 600 }}>{fmt(realisatie.voorbelastingLaag)}</td></tr>
                                        <tr><td><span className="pill" style={{ background: 'rgba(34,197,94,.12)', color: 'var(--green)' }}>21%</span></td><td colSpan={2} style={{ textAlign: 'right', color: 'var(--muted)' }}>non-food</td><td style={{ textAlign: 'right', fontWeight: 600 }}>{fmt(realisatie.voorbelastingHoog)}</td></tr>
                                    </tbody>
                                </table>
                            </div>
                            <div style={{ marginTop: 16, padding: 16, background: 'var(--bg)', borderRadius: 12, border: '1px solid var(--border)', display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12 }}>
                                <div>
                                    <div style={{ fontSize: 12, color: 'var(--muted)', fontWeight: 500 }}>Te dragen</div>
                                    <div style={{ fontSize: 18, fontWeight: 700, color: 'var(--brand)', marginTop: 2 }}>{jaarOmzet ? fmt(btwJaar.teDragen) : '—'}</div>
                                </div>
                                <div>
                                    <div style={{ fontSize: 12, color: 'var(--muted)', fontWeight: 500 }}>Voorbelasting</div>
                                    <div style={{ fontSize: 18, fontWeight: 700, color: 'var(--green)', marginTop: 2 }}>−{fmt(realisatie.totaalVoorbelasting)}</div>
                                </div>
                                <div style={{ borderLeft: '1px solid var(--border)', paddingLeft: 12 }}>
                                    <div style={{ fontSize: 12, color: 'var(--muted)', fontWeight: 500 }}>Saldo BTW</div>
                                    <div style={{ fontSize: 20, fontWeight: 700, color: btwJaar.saldo >= 0 ? 'var(--brand)' : 'var(--green)', marginTop: 2 }}>
                                        {!jaarOmzet ? '—' : btwJaar.saldo >= 0 ? fmt(btwJaar.saldo) : '+' + fmt(Math.abs(btwJaar.saldo))}
                                    </div>
                                    <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 2 }}>{!jaarOmzet ? wacht : btwJaar.saldo >= 0 ? 'aan Belastingdienst' : 'terug te vorderen'}</div>
                                </div>
                            </div>
                            <p style={{ margin: '12px 0 0', fontSize: 12, lineHeight: 1.5, color: 'var(--muted)' }}>
                                Heel {selectedYear}, ook wat al is aangegeven. Alle voorbelasting staat erin, ook van bonnen die je nog niet bevestigd hebt; de Aangifte telt alleen bevestigde bonnen.{zonderDatumTekst}
                            </p>
                        </div>
                    </MetallicCard>
                </PageSection>
            )}

            {/* ── AANGIFTE: Q-deadline + checklist + BTW-concept (Pillar #3) ── */}
            {tab === 'aangifte' && (
                <PageSection>
                    <AangifteTab facturen={facturen as any} bonnen={bonnen as any} />
                </PageSection>
            )}

            {/* ── BANK: afschrift-import + afletteren tegen facturen ── */}
            {tab === 'bank' && (
                <PageSection>
                    <BankTab />
                </PageSection>
            )}

            {/* ── CASHFLOW: 13-weken prognose (Pillar #1) ── */}
            {tab === 'cashflow' && (
                <PageSection>
                    <CashflowTab
                        offertes={offertes as any}
                        facturen={facturen as any}
                        events={events as any}
                        bonnen={bonnen as any}
                    />
                </PageSection>
            )}

            {/* ── TOP KLANTEN ── */}
            {tab === 'clients' && (
                <PageSection>
                    {/* Pillar #4 — klant-concentratie warning */}
                    <ConcentrationBanner facturen={omzetFacturen} omzet={omzetBron} />

                    <MetallicCard hover={false} className="mt-4">
                        <div className="panel-head">
                            <h3 style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                <Star size={12} style={{ color: 'var(--brand)' }} /> Top Klanten
                            </h3>
                            <span style={{ fontSize: 12, color: 'var(--muted)' }}>betaalde facturen</span>
                        </div>
                        {realisatie.topClients.length === 0 && <div className="empty-state"><Users size={14} /><p>Geen data beschikbaar</p></div>}
                        {realisatie.topClients.length > 0 && (
                            <>
                                <div style={{ height: 250, padding: '16px 0' }}>
                                    <ResponsiveContainer width="100%" height="100%" minWidth={100} minHeight={100}>
                                        <BarChart data={realisatie.topClients} layout="vertical" margin={{ top: 4, right: 32, left: 80, bottom: 4 }} barCategoryGap="25%">
                                            <XAxis type="number" tick={{ fill: 'var(--zinc)', fontSize: 9 }} axisLine={false} tickLine={false} tickFormatter={(v: number) => v >= 1000 ? '€' + Math.round(v / 1000) + 'k' : '€' + v} />
                                            <YAxis type="category" dataKey="naam" tick={{ fill: 'var(--text)', fontSize: 11, fontWeight: 600 }} axisLine={false} tickLine={false} width={76} />
                                            <Tooltip formatter={(v: number) => ['€' + v.toLocaleString('nl-NL'), 'Omzet']} contentStyle={{ background: 'var(--card-solid)', border: '1px solid var(--border)', color: 'var(--text)', borderRadius: 8, fontSize: 11 }} cursor={{ fill: 'rgba(234,183,80,.06)' }} />
                                            <Bar dataKey="omzet" radius={[0, 4, 4, 0]} fill="var(--brand)" />
                                        </BarChart>
                                    </ResponsiveContainer>
                                </div>
                                <div style={{ padding: '0 16px 16px' }}>
                                    {realisatie.topClients.map(function (c, i) {
                                        const pct = realisatie.betaald > 0 ? (c.omzet / realisatie.betaald) * 100 : 0;
                                        return (
                                            <div key={c.naam} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '8px 0', borderBottom: '1px solid var(--border)' }}>
                                                <span style={{ fontSize: 12, fontWeight: 900, color: 'var(--brand)', width: 20 }}>#{i + 1}</span>
                                                <span style={{ flex: 1, fontSize: 13, fontWeight: 600 }}>{c.naam}</span>
                                                <span style={{ fontSize: 12, color: 'var(--muted)' }}>{formatPercent(pct)}</span>
                                                <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--brand)' }}>{fmt(c.omzet)}</span>
                                            </div>
                                        );
                                    })}
                                </div>
                            </>
                        )}
                    </MetallicCard>
                </PageSection>
            )}

            {/* Bucket J — KIA Scenario Modal */}
            <KiaScenarioModal
                open={kiaModalOpen}
                onClose={() => setKiaModalOpen(false)}
                initialAmount={kiaInitialAmount}
                onSendToBookkeeper={handleSendScenarioToBookkeeper}
            />
        </Werkblad>
    );
}
