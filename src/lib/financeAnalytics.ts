/**
 * Finance Analytics — pure functies voor cashflow, aging, DSO, concentratie.
 * ─────────────────────────────────────────────────────────────────────────
 * Geen Anthropic-calls, geen Supabase-imports. Krijgt bonnen/facturen/events
 * als input → returnt berekend resultaat. Hierdoor:
 *   - Unit-testbaar zonder DB-mocks
 *   - Server-side veilig (kan in cron, server actions, API routes)
 *   - Client-side hergebruikbaar voor live calculaties
 *
 * Pillars threaded:
 *   #1 13-weken cashflow obv accepted offertes + vaste kosten + openstaande facturen
 *   #2 DSO + Aging buckets (0-30/30-60/60-90/90+)
 *   #4 Klant-concentratie (>30% = warning)
 */

import { isMissingBtwPct, resolveBtwPct } from '@/lib/btw-rules';
import { kassabonVragen, type FactuurKassabon } from '@/lib/factuurBijKassabon';
import { jaaromzet, teltAlsOmzet, type Jaaromzet } from '@/lib/jaaromzet';

export interface FactuurMin {
    id?: number | string;
    nummer?: string;
    client_naam?: string;
    datum?: string;
    vervaldatum?: string | null;
    betaaldatum?: string | null;
    status?: string;
    items?: Array<{ qty?: number; prijs?: number; btw?: number; desc?: string }> | null;
    /** Wat van deze factuur al in de kassa staat; `koppelKassabonnen` vult dit bij het laden. */
    kassabon?: FactuurKassabon | null;
}

export interface BonMin {
    datum?: string;
    totaal_bedrag?: number | string;
    rgs_code?: string | null;
    is_recurring?: boolean | null;
}

export interface OfferteMin {
    datum?: string;
    status?: string;
    aantal_gasten?: number;
    basis_prijs_pp?: number;
    vaste_kosten?: Array<{ bedrag?: number | string }>;
    event_id?: number | null;
}

export interface EventMin {
    id?: number;
    date?: string;
    guests?: number;
    ppp?: number;
    status?: string;
}

/* ────────────────────────────────────────────────────────────────────────
 * Aging + DSO — Pillar #2
 * ──────────────────────────────────────────────────────────────────────── */

export interface AgingBucket {
    label: '0-30' | '30-60' | '60-90' | '90+';
    count: number;
    bedrag: number;
    facturen: Array<{ id: number | string; nummer: string; client: string; bedrag: number; dagen_oud: number; vervaldatum: string }>;
}

export interface AgingResult {
    /** Days Sales Outstanding — gemiddelde tijd tussen factuurdatum en betaaldatum (betaalde facturen). */
    dso_days: number;
    /** Totaal openstaand bedrag in alle buckets. */
    totaal_openstaand: number;
    buckets: AgingBucket[];
}

const nettoTotaal = (items: FactuurMin['items']) => (items || []).reduce((s, it) => s + (Number(it.qty) || 0) * (Number(it.prijs) || 0), 0);

function lineTotal(items: FactuurMin['items']): number {
    if (!Array.isArray(items)) return 0;
    return items.reduce((s, it) => s + ((it.qty || 0) * (it.prijs || 0) * (1 + resolveBtwPct(it.btw) / 100)), 0);
}

export function computeAging(facturen: FactuurMin[], today: Date = new Date()): AgingResult {
    /* DSO uit BETAALDE facturen — som van (betaaldatum - factuurdatum), gemiddeld. */
    let dsoSum = 0;
    let dsoCount = 0;
    for (const f of facturen) {
        if (f.status === 'betaald' && f.betaaldatum && f.datum) {
            const diff = (new Date(f.betaaldatum).getTime() - new Date(f.datum).getTime()) / 86400000;
            if (diff >= 0 && diff < 365) {
                dsoSum += diff;
                dsoCount += 1;
            }
        }
    }
    const dso_days = dsoCount > 0 ? Math.round(dsoSum / dsoCount) : 0;

    /* Aging buckets uit OPENSTAANDE facturen. Vervaldatum-basis: hoe veel
       dagen geleden de vervaldatum is verstreken. Geen vervaldatum =
       fallback naar factuurdatum + 30. */
    const buckets: AgingResult['buckets'] = [
        { label: '0-30', count: 0, bedrag: 0, facturen: [] },
        { label: '30-60', count: 0, bedrag: 0, facturen: [] },
        { label: '60-90', count: 0, bedrag: 0, facturen: [] },
        { label: '90+', count: 0, bedrag: 0, facturen: [] },
    ];

    let totaal_openstaand = 0;

    for (const f of facturen) {
        if (f.status === 'betaald' || f.status === 'geannuleerd' || f.status === 'concept') continue;
        if (!f.datum) continue;
        const vervalDate = f.vervaldatum
            ? new Date(f.vervaldatum)
            : new Date(new Date(f.datum).getTime() + 30 * 86400000);
        const dagen_oud = Math.floor((today.getTime() - vervalDate.getTime()) / 86400000);
        const bedrag = lineTotal(f.items);
        if (bedrag <= 0) continue;
        totaal_openstaand += bedrag;

        let bucketIdx = 0;
        if (dagen_oud >= 90) bucketIdx = 3;
        else if (dagen_oud >= 60) bucketIdx = 2;
        else if (dagen_oud >= 30) bucketIdx = 1;
        else bucketIdx = 0;

        buckets[bucketIdx].count += 1;
        buckets[bucketIdx].bedrag += bedrag;
        buckets[bucketIdx].facturen.push({
            id: f.id ?? f.nummer ?? '?',
            nummer: f.nummer || '—',
            client: f.client_naam || 'Onbekend',
            bedrag: Math.round(bedrag),
            dagen_oud,
            vervaldatum: vervalDate.toISOString().slice(0, 10),
        });
    }

    return { dso_days, totaal_openstaand: Math.round(totaal_openstaand), buckets };
}

/* ────────────────────────────────────────────────────────────────────────
 * Klant-concentratie — Pillar #4
 * ──────────────────────────────────────────────────────────────────────── */

export interface ConcentrationResult {
    top_client: string | null;
    top_client_omzet: number;
    top_client_pct: number;
    totaal_omzet: number;
    /** True bij >30% van YTD omzet uit 1 klant. KvK MKB-Risico-Index 2025 drempel. */
    warning: boolean;
    /** Top 3 klanten met %. */
    top3: Array<{ naam: string; omzet: number; pct: number }>;
}

const CONCENTRATION_THRESHOLD = 0.30;

/** Alles zonder btw. `overigeOmzet` = kassa en webshop: zonder die lijkt elke factuurklant veel te groot. */
export function computeConcentration(facturen: FactuurMin[], overigeOmzet = 0): ConcentrationResult {
    const perClient: Record<string, number> = {};
    let totaal = overigeOmzet;
    for (const f of facturen) {
        if (!teltAlsOmzet(f)) continue;
        const heel = nettoTotaal(f.items);
        if (heel <= 0) continue;
        /* Bij een kassabon zit dit deel al in `overigeOmzet`, of bij een bon van vorig jaar in de omzet van toen. */
        const nieuw = heel - (f.kassabon?.delen ?? []).reduce((s, d) => s + d.omzet, 0);
        const t = f.kassabon?.dag && f.kassabon.dag.slice(0, 4) !== f.datum?.slice(0, 4) ? nieuw : heel;
        totaal += nieuw;
        if (t <= 0) continue;
        const naam = f.client_naam || 'Onbekend';
        perClient[naam] = (perClient[naam] || 0) + t;
    }
    const sorted = Object.entries(perClient)
        .map(([naam, omzet]) => ({ naam, omzet, pct: totaal > 0 ? omzet / totaal : 0 }))
        .sort((a, b) => b.omzet - a.omzet);

    const top = sorted[0];
    return {
        top_client: top?.naam || null,
        top_client_omzet: Math.round(top?.omzet || 0),
        top_client_pct: top ? Math.round(top.pct * 1000) / 10 : 0,
        totaal_omzet: Math.round(totaal),
        warning: !!top && top.pct > CONCENTRATION_THRESHOLD,
        top3: sorted.slice(0, 3).map(c => ({ naam: c.naam, omzet: Math.round(c.omzet), pct: Math.round(c.pct * 1000) / 10 })),
    };
}

/* ────────────────────────────────────────────────────────────────────────
 * 13-weken Cashflow forecast — Pillar #1
 * ──────────────────────────────────────────────────────────────────────── */

export interface CashflowWeek {
    week_start: string;       /* ISO yyyy-mm-dd, maandag */
    week_label: string;       /* "W23" */
    inkomend: number;         /* verwacht uit accepted offertes + open facturen */
    uitgaand: number;         /* vaste kosten + bekende recurring bonnen */
    netto: number;            /* inkomend - uitgaand */
    cumulatief: number;       /* lopend saldo vanaf start_balance */
    risico: boolean;          /* cumulatief < buffer_grens */
}

export interface CashflowResult {
    start_balance: number;
    buffer_grens: number;
    weeks: CashflowWeek[];
    /** Index van eerste week met risico=true, of -1 als geen. */
    first_risk_week_index: number;
    totaal_inkomend_13w: number;
    totaal_uitgaand_13w: number;
}

export interface CashflowInputs {
    /** Huidige kaspositie. Default 0 (we kennen geen banksaldo zonder integratie). */
    start_balance?: number;
    /** Minimumbuffer. Onder dit getal kleurt week rood. Default €2.500. */
    buffer_grens?: number;
    /** Maandelijkse vaste lasten (huur/abo's/verzekering). Worden door 4,33 gedeeld voor wekelijks. */
    monthly_fixed_costs?: number;
    /** Vandaag (override voor tests). */
    today?: Date;
}

export function computeCashflow(
    offertes: OfferteMin[],
    facturen: FactuurMin[],
    events: EventMin[],
    bonnen: BonMin[],
    inputs: CashflowInputs = {},
): CashflowResult {
    const today = inputs.today || new Date();
    const start_balance = inputs.start_balance ?? 0;
    const buffer_grens = inputs.buffer_grens ?? 2500;
    const monthly_fixed = inputs.monthly_fixed_costs ?? 0;
    const weekly_fixed = monthly_fixed / 4.33;

    /* 13 weken-grid: vandaag → 91 dagen vooruit, gegroepeerd per ISO-week. */
    const weeks: CashflowWeek[] = [];
    const monday = (d: Date) => {
        const x = new Date(d);
        const day = x.getDay() || 7;
        x.setDate(x.getDate() - day + 1);
        x.setHours(0, 0, 0, 0);
        return x;
    };
    const isoWeek = (d: Date) => {
        const target = new Date(d);
        target.setHours(0, 0, 0, 0);
        target.setDate(target.getDate() + 3 - (target.getDay() || 7));
        const week1 = new Date(target.getFullYear(), 0, 4);
        return 1 + Math.round(((target.getTime() - week1.getTime()) / 86400000 - 3 + ((week1.getDay() || 7) - 1)) / 7);
    };

    const startMon = monday(today);
    for (let i = 0; i < 13; i++) {
        const ws = new Date(startMon);
        ws.setDate(ws.getDate() + i * 7);
        weeks.push({
            week_start: ws.toISOString().slice(0, 10),
            week_label: `W${isoWeek(ws)}`,
            inkomend: 0,
            uitgaand: Math.round(weekly_fixed),
            netto: 0,
            cumulatief: 0,
            risico: false,
        });
    }

    const weekOf = (dateStr: string): number => {
        if (!dateStr) return -1;
        const d = new Date(dateStr);
        if (Number.isNaN(d.getTime())) return -1;
        const diff = Math.floor((d.getTime() - startMon.getTime()) / 86400000);
        if (diff < 0) return -1;
        const wk = Math.floor(diff / 7);
        return wk < 13 ? wk : -1;
    };

    /* INKOMEND laag 1: openstaande facturen — vervaldatum bepaalt week. */
    for (const f of facturen) {
        if (f.status === 'betaald' || f.status === 'geannuleerd' || f.status === 'concept') continue;
        const vd = f.vervaldatum || (f.datum ? new Date(new Date(f.datum).getTime() + 30 * 86400000).toISOString() : null);
        if (!vd) continue;
        const idx = weekOf(vd);
        if (idx < 0) continue;
        weeks[idx].inkomend += Math.round(lineTotal(f.items));
    }

    /* INKOMEND laag 2: accepted offertes — event-datum bepaalt week. We
       gebruiken event.date als offerte.event_id koppelt aan een event;
       anders skip (geen reliable forecast-datum). */
    const eventById: Record<number, EventMin> = {};
    for (const e of events) {
        if (e.id) eventById[e.id] = e;
    }
    for (const o of offertes) {
        if (!['goedgekeurd', 'geaccepteerd'].includes(o.status || '')) continue;
        const ev = o.event_id ? eventById[o.event_id] : null;
        const datum = ev?.date || o.datum;
        if (!datum) continue;
        const idx = weekOf(datum);
        if (idx < 0) continue;
        const gasten = o.aantal_gasten || ev?.guests || 0;
        const ppp = o.basis_prijs_pp || ev?.ppp || 0;
        const vk = (o.vaste_kosten || []).reduce((s, k) => s + (Number(k.bedrag) || 0), 0);
        const omzet = gasten * ppp + vk;
        weeks[idx].inkomend += Math.round(omzet);
    }

    /* UITGAAND: recurring bonnen — projecteer per week op vergelijkbare maand-datum.
       Heuristiek: bonnen met is_recurring=true OF rgs_code in [WBedHuur, WBedSwAbon,
       WBedTele, WBedEnGW] worden als terugkerend behandeld op dezelfde maand-dag. */
    const RECURRING_CODES = new Set(['WBedHuur', 'WBedSwAbon', 'WBedTele', 'WBedEnGW']);
    const recurringBonnen = bonnen.filter(b => b.is_recurring || (b.rgs_code && RECURRING_CODES.has(b.rgs_code)));
    for (const b of recurringBonnen) {
        if (!b.datum) continue;
        const day = new Date(b.datum).getDate();
        for (let wi = 0; wi < 13; wi++) {
            const ws = new Date(weeks[wi].week_start);
            const weekEnd = new Date(ws.getTime() + 6 * 86400000);
            if (day >= ws.getDate() && day <= weekEnd.getDate() && ws.getMonth() === weekEnd.getMonth()) {
                weeks[wi].uitgaand += Math.round(Number(b.totaal_bedrag) || 0);
                break;
            }
        }
    }

    /* Netto + cumulatief + risico. */
    let cum = start_balance;
    let first_risk = -1;
    for (let i = 0; i < weeks.length; i++) {
        weeks[i].netto = weeks[i].inkomend - weeks[i].uitgaand;
        cum += weeks[i].netto;
        weeks[i].cumulatief = cum;
        weeks[i].risico = cum < buffer_grens;
        if (weeks[i].risico && first_risk === -1) first_risk = i;
    }

    return {
        start_balance,
        buffer_grens,
        weeks,
        first_risk_week_index: first_risk,
        totaal_inkomend_13w: weeks.reduce((s, w) => s + w.inkomend, 0),
        totaal_uitgaand_13w: weeks.reduce((s, w) => s + w.uitgaand, 0),
    };
}

/* ────────────────────────────────────────────────────────────────────────
 * Q-deadlines + BTW-concept rubrieken — Pillar #3
 * ──────────────────────────────────────────────────────────────────────── */

export interface BtwAangiftePeriod {
    year: number;
    quarter: 1 | 2 | 3 | 4;
    start_date: string;
    end_date: string;
    deadline: string;        /* Belastingdienst-deadline */
    days_until_deadline: number;
    is_open: boolean;        /* Q-periode al verstreken */
}

export function currentQuarterPeriod(today: Date = new Date()): BtwAangiftePeriod {
    const y = today.getFullYear();
    const m = today.getMonth();
    /* Bepaal welk kwartaal we MOMENTEEL nog moeten aangeven. Tussen einde Q
       en deadline-maand zit de "aangifte-window". Vóór einde Q = vorig Q. */
    let quarter: 1 | 2 | 3 | 4;
    let year = y;
    if (m === 0) { quarter = 4; year = y - 1; }           /* januari = Q4 vorig jaar aangeven */
    else if (m <= 3) { quarter = 1; }                      /* feb-apr = Q1 aangeven */
    else if (m <= 6) { quarter = 2; }                      /* mei-jul = Q2 */
    else if (m <= 9) { quarter = 3; }                      /* aug-okt = Q3 */
    else { quarter = 4; }                                  /* nov-dec = Q4 */

    return quarterPeriod(year, quarter, today);
}

/**
 * Bouwt de periode-info voor een EXPLICIET jaar+kwartaal (voor historie /
 * vastgezette aangiftes). currentQuarterPeriod() bepaalt eerst wélk kwartaal
 * en delegeert hierheen.
 */
export function quarterPeriod(year: number, quarter: 1 | 2 | 3 | 4, today: Date = new Date()): BtwAangiftePeriod {
    const startMonth = (quarter - 1) * 3;
    /* UTC builders — voorkomt off-by-one bij local-TZ ↔ ISO conversie. */
    const start_date = new Date(Date.UTC(year, startMonth, 1)).toISOString().slice(0, 10);
    const end_date = new Date(Date.UTC(year, startMonth + 3, 0)).toISOString().slice(0, 10);
    /* Belastingdienst-deadline: laatste dag van eerste maand ná Q (= dag 0 van 2e maand erna). */
    const deadlineMonthIdx = startMonth + 4;
    const deadlineYear = deadlineMonthIdx > 12 ? year + 1 : year;
    const deadlineMonthAdj = deadlineMonthIdx > 12 ? deadlineMonthIdx - 12 : deadlineMonthIdx;
    const deadlineDate = new Date(Date.UTC(deadlineYear, deadlineMonthAdj, 0));
    const deadline = deadlineDate.toISOString().slice(0, 10);
    const days_until_deadline = Math.ceil((deadlineDate.getTime() - today.getTime()) / 86400000);
    const is_open = days_until_deadline >= 0;

    return { year, quarter, start_date, end_date, deadline, days_until_deadline, is_open };
}

/**
 * Een factuurregel die NIET automatisch in een rubriek te plaatsen is.
 *
 * Bestaat omdat de vorige versie zulke regels stil liet vallen: een 0%-regel
 * belandde in geen enkele rubriek en verdween daarmee ongemerkt uit de
 * aangifte. Een zichtbare lijst is veiliger dan een stil verkeerd totaal.
 */
/**
 * Verlegde BTW op een inkoop: de buitenlandse leverancier rekent geen
 * Nederlandse BTW, wij geven die zelf aan (4a/4b) en trekken hem weer af (5b).
 *   'buiten_eu' → rubriek 4a (bv. software-abonnement van een Amerikaans bedrijf)
 *   'binnen_eu' → rubriek 4b (leveringen/diensten van een ondernemer uit een EU-land)
 * Zie migratie 20261026140000_bonnen_btw_verlegd.sql.
 */
export type BtwVerlegd = 'buiten_eu' | 'binnen_eu';

/** Tarief waartegen verlegde BTW wordt aangegeven. Alleen 21% wordt ondersteund. */
export const VERLEGD_PCT = 21;

/** Bon met de velden die voor de voorbelasting (5b) nodig zijn. */
export type BonVoorbelasting = BonMin & {
    btw_laag_bedrag?: number | string | null;
    btw_hoog_bedrag?: number | string | null;
    netto_bedrag?: number | string | null;
    /** Zie migratie voorbelasting_bevestigd — pas true na menselijke controle. */
    voorbelasting_bevestigd?: boolean | null;
    /** Zakelijk gebruik in procenten (0-100). Leeg = 100. */
    zakelijk_pct?: number | string | null;
    /** Leeg = gewone Nederlandse bon. */
    btw_verlegd?: BtwVerlegd | string | null;
};

/**
 * Eén kassaregel (pos_order_items), al genormaliseerd naar euro's.
 * De BTW komt uit de kassa zelf (line_btw_cents) en wordt NIET opnieuw
 * uitgerekend: de kassa rondt per regel af, en dat is wat de klant betaalde.
 */
export interface KassaRegel {
    /** Verkoopdag (YYYY-MM-DD, Nederlandse tijd). */
    datum: string;
    /** 9 of 21; null als de kassa geen tarief vastlegde. */
    btw_pct: number | null;
    omzet: number;
    btw: number;
    /** Voor de gatenlijst. */
    omschrijving?: string;
    referentie?: string;
    /** Waar de omzet vandaan komt; leeg is de oude kassa. */
    bron?: 'kassa_oud' | 'webshop' | 'toonbank';
}

/** Hoeveel BTW een bon oplevert — gewone BTW, of verlegde BTW over het netto bedrag. */
export function bonBtwBedrag(b: BonVoorbelasting): number {
    if (b.btw_verlegd === 'buiten_eu' || b.btw_verlegd === 'binnen_eu') {
        return Math.round(bonVerlegdGrondslag(b) * VERLEGD_PCT) / 100;
    }
    return (Number(b.btw_laag_bedrag) || 0) + (Number(b.btw_hoog_bedrag) || 0);
}

/**
 * Grondslag voor verlegde BTW. Op zo'n factuur staat geen Nederlandse BTW,
 * dus het netto bedrag is het factuurbedrag. Valt terug op het totaal als het
 * netto bedrag leeg is.
 */
export function bonVerlegdGrondslag(b: BonVoorbelasting): number {
    const netto = b.netto_bedrag;
    if (netto !== null && netto !== undefined && netto !== '' && Number.isFinite(Number(netto))) {
        return Number(netto);
    }
    return Number(b.totaal_bedrag) || 0;
}

/** Wacht deze bon nog op bevestiging van de voorbelasting? */
export function bonWachtOpVoorbelasting(b: BonVoorbelasting): boolean {
    return b.voorbelasting_bevestigd !== true && bonBtwBedrag(b) !== 0;
}

export interface BtwGat {
    bron: 'factuur' | 'kassa';
    referentie: string;
    datum: string;
    omschrijving: string;
    /** Netto omzet van de regel. */
    bedrag: number;
    /** Het gevonden percentage, of null als er geen tarief in de data stond. */
    pct: number | null;
    reden: string;
}

export interface BtwAangifteRubrieken {
    /** 1a — Leveringen/diensten belast met hoog tarief (21%) */
    rubriek_1a: { omzet: number; btw: number };
    /** 1b — Leveringen/diensten belast met laag tarief (9%) */
    rubriek_1b: { omzet: number; btw: number };
    /**
     * 2a — Leveringen/diensten waarbij de omzetbelasting naar ÓNS is verlegd.
     *
     * Dit is BINNENLANDSE verlegging (bv. onderaanneming, of inkoop waarbij een
     * Nederlandse leverancier de btw naar ons verlegt). Nadrukkelijk NIET
     * intra-EU: die horen in 4b (EU) respectievelijk 4a (buiten de EU), waar de
     * verschuldigde btw óók weer als voorbelasting in 5b terugkomt.
     *
     * Tot 2026-07-29 stond hier "B2B intra-EU" — verkeerd. Verlegde BTW van
     * buitenlandse leveranciers staat sinds 2026-10-26 in 4a/4b (via
     * bonnen.btw_verlegd). Hier wordt niets automatisch in geboekt: alles wat
     * hierop lijkt komt in `gaten` te staan voor handmatige verwerking.
     */
    rubriek_2a: { omzet: number; btw: number };
    /** 3a — Leveringen naar landen buiten EU — niet automatisch bepaald */
    rubriek_3a: { omzet: number };
    /** 3b — Leveringen naar EU-landen — niet automatisch bepaald */
    rubriek_3b: { omzet: number };
    /** 4a — Leveringen/diensten uit landen buiten de EU (verlegde BTW op bonnen) */
    rubriek_4a: { omzet: number; btw: number };
    /** 4b — Leveringen/diensten uit landen binnen de EU (verlegde BTW op bonnen) */
    rubriek_4b: { omzet: number; btw: number };
    /** 5a — Verschuldigde omzetbelasting (som 1a + 1b + 2a + 4a + 4b) */
    rubriek_5a: number;
    /** 5b — Voorbelasting (bevestigde bonnen, inclusief verlegde BTW) */
    rubriek_5b: number;
    /** Opbouw van 5b: BTW 9%, BTW 21% en verlegde BTW (na zakelijk-%). */
    rubriek_5b_detail: { laag: number; hoog: number; verlegd: number };
    /**
     * Kassaverkoop die in 1a/1b zit — los getoond zodat te zien is hoeveel
     * van de omzet uit de kassa komt (en of er testbestellingen tussen zitten).
     */
    kassa: {
        omzet_hoog: number; btw_hoog: number;
        omzet_laag: number; btw_laag: number;
        regels: number;
    };
    /** Saldo te betalen (positief) of terug te vragen (negatief) */
    saldo: number;
    /** Regels die handmatig verwerkt moeten worden; zie BtwGat. */
    gaten: BtwGat[];
    /** Som van de netto bedragen in `gaten` — hoeveel omzet buiten de telling valt. */
    gaten_bedrag: number;
    /** BTW op bonnen die nog niet als voorbelasting is bevestigd — NIET in 5b. */
    voorbelasting_onbevestigd: number;
    /** Aantal bonnen dat op bevestiging wacht. */
    voorbelasting_onbevestigd_count: number;
}

export function computeBtwAangifte(
    facturen: FactuurMin[],
    bonnen: BonVoorbelasting[],
    period: BtwAangiftePeriod,
    kassa: KassaRegel[] = [],
): BtwAangifteRubrieken {
    const r: BtwAangifteRubrieken = {
        rubriek_1a: { omzet: 0, btw: 0 },
        rubriek_1b: { omzet: 0, btw: 0 },
        rubriek_2a: { omzet: 0, btw: 0 },
        rubriek_3a: { omzet: 0 },
        rubriek_3b: { omzet: 0 },
        rubriek_4a: { omzet: 0, btw: 0 },
        rubriek_4b: { omzet: 0, btw: 0 },
        rubriek_5a: 0,
        rubriek_5b: 0,
        rubriek_5b_detail: { laag: 0, hoog: 0, verlegd: 0 },
        kassa: { omzet_hoog: 0, btw_hoog: 0, omzet_laag: 0, btw_laag: 0, regels: 0 },
        saldo: 0,
        gaten: [],
        gaten_bedrag: 0,
        voorbelasting_onbevestigd: 0,
        voorbelasting_onbevestigd_count: 0,
    };

    /* FACTUURSTELSEL: meegeteld wordt elke niet-vervallen factuur met een
       factuurdatum in de periode, ongeacht of hij al betaald is.
       Let op — hier stond tot 2026-07-29 in commentaar dat dit "kasstelsel"
       was en op status=betaald filterde. Geen van beide klopte; alleen
       concept en geannuleerd worden overgeslagen. De keuze tussen factuur- en
       kasstelsel hoort per administratie vast te liggen (accounting kernel);
       tot die tijd is dit expliciet factuurstelsel. */
    for (const f of facturen) {
        if (!f.datum) continue;
        if (f.datum < period.start_date || f.datum > period.end_date) continue;
        if (!teltAlsOmzet(f)) continue;

        /* Factuur bij een kassabon: dat deel telt al via de kassa. */
        for (const d of f.kassabon?.delen ?? []) {
            const rubriek = d.btw_pct === 21 ? r.rubriek_1a : r.rubriek_1b;
            rubriek.omzet -= d.omzet;
            rubriek.btw -= d.btw;
        }

        for (const [idx, it] of (f.items || []).entries()) {
            const omzet = (it.qty || 0) * (it.prijs || 0);
            const ontbreekt = isMissingBtwPct(it.btw);
            const pct = ontbreekt ? null : resolveBtwPct(it.btw);

            const gat = (reden: string) => {
                r.gaten.push({
                    bron: 'factuur',
                    referentie: f.nummer || String(f.id ?? '?'),
                    datum: f.datum!,
                    omschrijving:
                        (it as { omschrijving?: string }).omschrijving || `regel ${idx + 1}`,
                    bedrag: omzet,
                    pct,
                    reden,
                });
                r.gaten_bedrag += omzet;
            };

            if (pct === 21) {
                r.rubriek_1a.omzet += omzet;
                r.rubriek_1a.btw += omzet * 0.21;
            } else if (pct === 9) {
                r.rubriek_1b.omzet += omzet;
                r.rubriek_1b.btw += omzet * 0.09;
            } else if (pct === null) {
                gat('Geen BTW-tarief ingevuld op deze regel.');
            } else if (pct === 0) {
                /* 0% kan verlegging (2a/4a/4b), export (3a), EU-levering (3b),
                   nultarief of vrijstelling zijn. Het datamodel legt dat verschil
                   niet vast, dus is het niet af te leiden — en fout raden maakt
                   de aangifte te hoog of te laag. */
                gat('0%: reden onbekend (verlegd, export, EU-levering of vrijgesteld). Handmatig indelen.');
            } else {
                gat(`Percentage ${pct}% past in geen NL-rubriek (verwacht 0, 9 of 21).`);
            }
        }
    }

    /* Kassaverkoop — 1a/1b, op de verkoopdag. De kassa legt per regel
       zelf omzet en BTW vast; die bedragen worden overgenomen, niet herrekend. */
    for (const k of kassa) {
        if (!k.datum || k.datum < period.start_date || k.datum > period.end_date) continue;
        r.kassa.regels += 1;
        if (k.btw_pct === 21) {
            r.rubriek_1a.omzet += k.omzet;
            r.rubriek_1a.btw += k.btw;
            r.kassa.omzet_hoog += k.omzet;
            r.kassa.btw_hoog += k.btw;
        } else if (k.btw_pct === 9) {
            r.rubriek_1b.omzet += k.omzet;
            r.rubriek_1b.btw += k.btw;
            r.kassa.omzet_laag += k.omzet;
            r.kassa.btw_laag += k.btw;
        } else {
            r.gaten.push({
                bron: 'kassa',
                referentie: k.referentie || 'kassa',
                datum: k.datum,
                omschrijving: k.omschrijving || 'kassaregel',
                bedrag: k.omzet,
                pct: k.btw_pct,
                reden: k.btw_pct === null
                    ? 'Kassaregel zonder BTW-tarief.'
                    : `Kassaregel met ${k.btw_pct}% — past in geen NL-rubriek (verwacht 9 of 21).`,
            });
            r.gaten_bedrag += k.omzet;
        }
    }

    /* Voorbelasting uit bonnen — 5b.
       Aftrek vereist zakelijk gebruik én een factuur die aan de eisen voldoet.
       Alleen bonnen die daar expliciet op zijn nagelopen tellen mee; de rest
       komt in `voorbelasting_onbevestigd` te staan. Zie F6 in de veiligheids-
       fase: bestaande bonnen staan op niet-bevestigd, dus 5b daalt. Dat is de
       bedoeling — het oude getal was te hoog, niet te laag. */
    for (const b of bonnen) {
        if (!b.datum) continue;
        if (b.datum < period.start_date || b.datum > period.end_date) continue;
        const btwBedrag = bonBtwBedrag(b);

        /* Verlegde BTW is verschuldigd zodra de dienst is afgenomen — ook als
           de aftrek (hieronder) nog niet is bevestigd. */
        if (b.btw_verlegd === 'buiten_eu' || b.btw_verlegd === 'binnen_eu') {
            const doel = b.btw_verlegd === 'buiten_eu' ? r.rubriek_4a : r.rubriek_4b;
            doel.omzet += bonVerlegdGrondslag(b);
            doel.btw += btwBedrag;
        }
        if (btwBedrag === 0) continue;

        const bevestigd = b.voorbelasting_bevestigd === true;
        /* Zakelijk deel: 100 als niets is ingevuld. */
        const zakelijkPct = Number.isFinite(Number(b.zakelijk_pct))
            ? Math.min(100, Math.max(0, Number(b.zakelijk_pct)))
            : 100;

        if (bevestigd) {
            const deel = zakelijkPct / 100;
            r.rubriek_5b += btwBedrag * deel;
            if (b.btw_verlegd === 'buiten_eu' || b.btw_verlegd === 'binnen_eu') {
                r.rubriek_5b_detail.verlegd += btwBedrag * deel;
            } else {
                r.rubriek_5b_detail.laag += (Number(b.btw_laag_bedrag) || 0) * deel;
                r.rubriek_5b_detail.hoog += (Number(b.btw_hoog_bedrag) || 0) * deel;
            }
        } else {
            r.voorbelasting_onbevestigd += btwBedrag;
            r.voorbelasting_onbevestigd_count += 1;
        }
    }

    /* Ronding op centen per rubriek vóór het optellen, zodat 5a precies de
       som is van de bedragen die op het scherm staan. */
    const round = (n: number) => Math.round(n * 100) / 100;
    r.rubriek_1a = { omzet: round(r.rubriek_1a.omzet), btw: round(r.rubriek_1a.btw) };
    r.rubriek_1b = { omzet: round(r.rubriek_1b.omzet), btw: round(r.rubriek_1b.btw) };
    r.rubriek_2a = { omzet: round(r.rubriek_2a.omzet), btw: round(r.rubriek_2a.btw) };
    r.rubriek_4a = { omzet: round(r.rubriek_4a.omzet), btw: round(r.rubriek_4a.btw) };
    r.rubriek_4b = { omzet: round(r.rubriek_4b.omzet), btw: round(r.rubriek_4b.btw) };
    r.kassa = {
        omzet_hoog: round(r.kassa.omzet_hoog), btw_hoog: round(r.kassa.btw_hoog),
        omzet_laag: round(r.kassa.omzet_laag), btw_laag: round(r.kassa.btw_laag),
        regels: r.kassa.regels,
    };

    r.rubriek_5a = r.rubriek_1a.btw + r.rubriek_1b.btw + r.rubriek_2a.btw
        + r.rubriek_4a.btw + r.rubriek_4b.btw;
    r.saldo = r.rubriek_5a - round(r.rubriek_5b);

    r.rubriek_5a = round(r.rubriek_5a);
    r.rubriek_5b = round(r.rubriek_5b);
    r.rubriek_5b_detail = {
        laag: round(r.rubriek_5b_detail.laag),
        hoog: round(r.rubriek_5b_detail.hoog),
        verlegd: round(r.rubriek_5b_detail.verlegd),
    };
    r.saldo = round(r.saldo);
    r.gaten_bedrag = round(r.gaten_bedrag);
    r.voorbelasting_onbevestigd = round(r.voorbelasting_onbevestigd);

    return r;
}

/* ────────────────────────────────────────────────────────────────────────
 * "Klopt het?"-controle — de ingebouwde boekhouder die fouten vangt vóór
 * de aangifte de deur uit gaat. Pure functie, geen AI: puur data-checks.
 * ──────────────────────────────────────────────────────────────────────── */

export type CheckSeverity = 'error' | 'warning' | 'ok';

export interface BoekhoudCheck {
    id: string;
    /** 'error' = moet je fixen (kloppendheid/wettelijk); 'warning' = controleer; 'ok' = goed. */
    severity: CheckSeverity;
    label: string;
    detail: string;
    /** Aantal probleemgevallen (0 = ok). */
    count: number;
    /** Verwijzingen (factuurnummers e.d.) zodat de gebruiker weet WÁT hij moet checken. */
    refs?: string[];
}

/**
 * Scant facturen + bonnen op de klassieke boekhoud-fouten die een aangifte
 * scheeftrekken. Bewust géén tarief-gok: 0%-BTW wordt geflagd, niet
 * automatisch "gecorrigeerd" (BTW-tarief bepalen is mensenwerk).
 */
export function computeBoekhoudChecks(
    facturen: FactuurMin[],
    bonnen: Array<BonMin & { btw_laag_bedrag?: number | string; btw_hoog_bedrag?: number | string; ai_classify_status?: string }>,
    period: BtwAangiftePeriod,
): BoekhoudCheck[] {
    const inPeriode = (d?: string | null) => !!d && d >= period.start_date && d <= period.end_date;
    const periodFacturen = facturen.filter(f => inPeriode(f.datum));
    const periodBonnen = bonnen.filter(b => inPeriode(b.datum));
    const nr = (f: FactuurMin) => f.nummer || String(f.id ?? '?');
    const checks: BoekhoudCheck[] = [];

    /* 1. Factuur met 0% BTW terwijl er een bedrag op staat — verkeerd-tarief-risico. */
    const nulBtw = periodFacturen.filter(f =>
        (f.items || []).some(it =>
            (Number(it.btw) || 0) === 0 && (Number(it.qty) || 0) * (Number(it.prijs) || 0) !== 0,
        ),
    );
    checks.push({
        id: 'nul_btw',
        severity: nulBtw.length ? 'error' : 'ok',
        label: 'BTW-tarief op elke factuur',
        detail: nulBtw.length
            ? `${nulBtw.length} factuur(en) met 0% BTW terwijl er wél een bedrag op staat — controleer of dit 9% (eten) of 21% (drank/verhuur) moet zijn`
            : 'Elke factuur met een bedrag heeft een BTW-tarief',
        count: nulBtw.length,
        refs: nulBtw.map(nr),
    });

    /* 2. Dubbele factuurnummers — wettelijk moeten nummers uniek zijn (jaarbreed). */
    const perNummer = new Map<string, number>();
    for (const f of facturen) {
        if (!f.nummer) continue;
        perNummer.set(f.nummer, (perNummer.get(f.nummer) || 0) + 1);
    }
    const dubbel = [...perNummer.entries()].filter(([, n]) => n > 1).map(([k]) => k);
    checks.push({
        id: 'dubbele_nummers',
        severity: dubbel.length ? 'error' : 'ok',
        label: 'Unieke factuurnummers',
        detail: dubbel.length
            ? `${dubbel.length} factuurnummer(s) komen dubbel voor — wettelijk moet elk nummer uniek zijn`
            : 'Alle factuurnummers zijn uniek',
        count: dubbel.length,
        refs: dubbel,
    });

    /* 3. Concept-facturen in de periode — tellen NIET mee tot ze verzonden zijn. */
    const concepten = periodFacturen.filter(f => f.status === 'concept');
    checks.push({
        id: 'concept_facturen',
        severity: concepten.length ? 'warning' : 'ok',
        label: 'Alle facturen verzonden',
        detail: concepten.length
            ? `${concepten.length} concept-factuur(en) in dit kwartaal — deze tellen NIET mee in je aangifte tot je ze verstuurt`
            : 'Geen openstaande concepten in dit kwartaal',
        count: concepten.length,
        refs: concepten.map(nr),
    });

    /* 4. Facturen bij een kassabon: een bon die niet past, telt mogelijk dubbel. */
    const bijBon = periodFacturen.filter(f => f.kassabon);
    if (bijBon.length) {
        const vragen = bijBon.filter(f => f.kassabon!.vraag), goed = bijBon.length - vragen.length;
        checks.push({
            id: 'factuur_bij_kassabon',
            severity: vragen.length ? 'warning' : 'ok',
            label: 'Facturen bij een kassabon',
            detail: vragen.length
                ? kassabonVragen(vragen).join('; ')
                : `${goed} ${goed === 1 ? 'factuur hoort' : 'facturen horen'} bij een kassabon en ${goed === 1 ? 'telt' : 'tellen'} niet nog eens mee`,
            count: vragen.length,
            refs: vragen.map(nr),
        });
    }

    /* 5. Niet (zeker) geclassificeerde bonnen — kan de voorbelasting beïnvloeden. */
    const teClassificeren = periodBonnen.filter(b => {
        const s = b.ai_classify_status;
        return s === 'pending' || s === 'twijfel' || !b.rgs_code;
    });
    checks.push({
        id: 'bonnen_classificatie',
        severity: teClassificeren.length ? 'warning' : 'ok',
        label: 'Alle bonnen geclassificeerd',
        detail: teClassificeren.length
            ? `${teClassificeren.length} bon(nen) nog niet (zeker) gecategoriseerd — controleer voordat je de voorbelasting vertrouwt`
            : `Alle ${periodBonnen.length} bonnen in dit kwartaal zijn verwerkt`,
        count: teClassificeren.length,
    });

    return checks;
}

/* ────────────────────────────────────────────────────────────────────────
 * Resultatenrekening (Winst & Verlies) — omzet minus kosten = wat je écht
 * overhoudt. Alle bedragen EXCLUSIEF BTW (BTW is geen omzet/kost, dat is een
 * doorlopende post naar de Belastingdienst).
 * ──────────────────────────────────────────────────────────────────────── */

export interface Resultatenrekening {
    omzet: number;                 /* excl. BTW: kassa, webshop en facturen (concept telt niet mee) */
    omzet_bron: Jaaromzet;         /* waar die omzet vandaan komt, ook per maand */
    kosten_totaal: number;         /* excl. BTW */
    resultaat: number;             /* omzet - kosten (+ = winst, - = verlies) */
    marge_pct: number;
    kosten_per_categorie: Array<{ label: string; bedrag: number }>;
    omzet_facturen: number;
    kosten_bonnen: number;
    per_maand: Array<{ maand: string; omzet: number; kosten: number; resultaat: number }>;
}

type KostenBon = BonMin & {
    netto_bedrag?: number | string | null;
    btw_laag_bedrag?: number | string | null;
    btw_hoog_bedrag?: number | string | null;
    rgs_category_label?: string | null;
    categorie?: string | null;
};

/** Wat een bon kost zonder btw: het netto bedrag, en als dat leeg is het totaal min de btw. */
function bonKosten(b: KostenBon): number {
    return b.netto_bedrag != null && b.netto_bedrag !== ''
        ? Number(b.netto_bedrag)
        : (Number(b.totaal_bedrag) || 0) - (Number(b.btw_laag_bedrag) || 0) - (Number(b.btw_hoog_bedrag) || 0);
}

export function computeResultatenrekening(
    facturen: FactuurMin[],
    bonnen: KostenBon[],
    year: number,
    verkoop: KassaRegel[] = [],
): Resultatenrekening {
    const y = String(year);
    const omzet_bron = jaaromzet(facturen, verkoop, year);
    const omzet = omzet_bron.totaal;

    /* Kosten excl. BTW uit bonnen, gegroepeerd op RGS-categorie. */
    const catMap = new Map<string, number>();
    const maandKosten = new Map<string, number>();
    let kosten_bonnen = 0;
    for (const b of bonnen) {
        if (!b.datum || !b.datum.startsWith(y)) continue;
        const netto = bonKosten(b);
        maandKosten.set(b.datum.slice(0, 7), (maandKosten.get(b.datum.slice(0, 7)) || 0) + netto);
        const label = b.rgs_category_label || b.categorie || 'Overige kosten';
        catMap.set(label, (catMap.get(label) || 0) + netto);
        kosten_bonnen++;
    }
    const kosten_per_categorie = [...catMap.entries()]
        .map(([label, bedrag]) => ({ label, bedrag: Math.round(bedrag * 100) / 100 }))
        .sort((a, b) => b.bedrag - a.bedrag);
    const kosten_totaal = Math.round(kosten_per_categorie.reduce((s, c) => s + c.bedrag, 0) * 100) / 100;

    const resultaat = Math.round((omzet - kosten_totaal) * 100) / 100;
    const marge_pct = omzet > 0 ? Math.round((resultaat / omzet) * 1000) / 10 : 0;
    const per_maand = omzet_bron.maanden.map((m) => {
        const kosten = Math.round((maandKosten.get(m.maand) || 0) * 100) / 100;
        return { maand: m.maand, omzet: m.totaal, kosten, resultaat: Math.round((m.totaal - kosten) * 100) / 100 };
    });

    return { omzet, omzet_bron, kosten_totaal, resultaat, marge_pct, kosten_per_categorie, omzet_facturen: omzet_bron.aantalFacturen, kosten_bonnen, per_maand };
}

/* ────────────────────────────────────────────────────────────────────────
 * Vermogenspositie ("balans light") — wat heb je nog tegoed vs wat moet je
 * nog betalen, plus je BTW-positie. Momentopname; geen formele balans met
 * bank/kas/eigen vermogen (dat vereist beginbalansen — jaarafsluiting/boekhouder).
 * ──────────────────────────────────────────────────────────────────────── */

export interface Balans {
    debiteuren: number;         /* open facturen incl. BTW (nog te ontvangen) */
    debiteuren_count: number;
    crediteuren: number;        /* nog te betalen inkoop (meestal 0 — bonnen zijn kwitanties) */
    btw_vordering: number;      /* van Belastingdienst terug te vorderen */
    btw_schuld: number;         /* aan Belastingdienst af te dragen */
    btw_onbevestigd: number;    /* btw op bonnen die nog niet bevestigd zijn: zit niet in schuld of vordering */
    netto: number;              /* debiteuren + btw_vordering - crediteuren - btw_schuld */
}

const OPEN_ISSUED = new Set(['verzonden', 'verlopen', 'vervallen']);

export function computeBalans(
    facturen: FactuurMin[],
    bonnen: BonVoorbelasting[],
    year: number,
    verkoop: KassaRegel[] = [],
): Balans {
    /* Debiteuren = verstuurde-maar-onbetaalde facturen, incl. BTW. */
    let debiteuren = 0, debiteuren_count = 0;
    for (const f of facturen) {
        if (!OPEN_ISSUED.has(f.status || '')) continue;
        let incl = 0, heeft = false;
        for (const it of f.items || []) {
            incl += (Number(it.qty) || 0) * (Number(it.prijs) || 0) * (1 + resolveBtwPct(it.btw) / 100);
            heeft = true;
        }
        if (heeft) { debiteuren += incl; debiteuren_count++; }
    }
    debiteuren = Math.round(debiteuren * 100) / 100;

    /* BTW-positie over het boekjaar (verschuldigd - voorbelasting). */
    const yearPeriod: BtwAangiftePeriod = {
        year, quarter: 1, start_date: `${year}-01-01`, end_date: `${year}-12-31`,
        deadline: `${year}-12-31`, days_until_deadline: 0, is_open: true,
    };
    const btw = computeBtwAangifte(facturen, bonnen, yearPeriod, verkoop);
    const btw_schuld = btw.saldo > 0 ? Math.round(btw.saldo * 100) / 100 : 0;
    const btw_vordering = btw.saldo < 0 ? Math.round(-btw.saldo * 100) / 100 : 0;

    const crediteuren = 0; /* bonnen zijn betaalde kwitanties → geen openstaande schuld */
    const netto = Math.round((debiteuren + btw_vordering - crediteuren - btw_schuld) * 100) / 100;

    return { debiteuren, debiteuren_count, crediteuren, btw_vordering, btw_schuld, btw_onbevestigd: btw.voorbelasting_onbevestigd, netto };
}
