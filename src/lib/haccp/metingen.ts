/**
 * Alleen wat echt gemeten is.
 *
 * In `haccp_records` staan ook rijen die niemand gemeten heeft: bij een
 * geaccepteerde offerte ontstaan vanzelf regels met 0,0 °C en status "ok".
 * Een echte meting heeft een mens die hem bevestigde. Alles wat het scherm, het
 * archief, de trends en de NVWA-pdf tonen, gaat door deze regels.
 */
import type { HaccpCheck, HaccpEvent, HaccpLogEntry } from '@/app/haccp/_data';

export interface HaccpMeting {
    id: number;
    event_id: number | null;
    plan_item_id: string | null;
    wat: string | null;
    temp: number | null;
    check_type: string | null;
    status: string | null;
    chef: string | null;
    notitie: string | null;
    confirmed_by_user_id: string | null;
    auto_logged: boolean | null;
    created_at: string;
    /** Waarom deze meting opviel (haccp_anomaly_findings), anders leeg. */
    anomaly?: string | null;
}

export function isEchteMeting(m: HaccpMeting): boolean {
    return !!m.confirmed_by_user_id && m.auto_logged !== true;
}

/** Wat iemand intikt: een temperatuur, of een notitie zonder temperatuur. */
export function leesWaarde(invoer: string): { temp: number | null; tekst: string } {
    const tekst = invoer.trim();
    const m = tekst.match(/^([+-]?\d+(?:[.,]\d+)?)\s*(?:°\s*c?|graden|c)?$/i);
    return { temp: m ? Number(m[1].replace(',', '.')) : null, tekst };
}

const NORM = /(≥|≤|>=|<=|>|<|min(?:imaal|\.)?|max(?:imaal|\.)?)\s*(-?\d+(?:[.,]\d+)?)\s*°/gi;

export function vraagtTemperatuur(norm: string): boolean {
    return /°|\bgraden\b/i.test(norm);
}

/** Voldoet de temperatuur aan de norm? null = dat valt uit deze tekst niet op te maken. */
export function beoordeelNorm(norm: string, temp: number): 'ok' | 'afwijking' | null {
    const eisen = [...norm.matchAll(NORM)].map((m) => {
        const minimaal = /^(≥|>|min)/i.test(m[1]);
        const grens = Number(m[2].replace(',', '.'));
        return { minimaal, grens, klopt: minimaal ? temp >= grens : temp <= grens };
    });
    if (eisen.length === 0 || eisen.length > 2) return null;
    if (eisen.length === 1) return eisen[0].klopt ? 'ok' : 'afwijking';
    const onder = eisen.find((e) => e.minimaal);
    const boven = eisen.find((e) => !e.minimaal);
    if (!onder || !boven) return null;
    if (onder.grens <= boven.grens) return onder.klopt && boven.klopt ? 'ok' : 'afwijking';
    /* "≤ 7°C (koud) / ≥ 65°C (warm)": één van beide geldt. Zonder / of "of" is
       het een verloop ("van 60 naar 7") en zegt één meting niets. */
    if (!/\/|\bof\b/i.test(norm)) return null;
    return onder.klopt || boven.klopt ? 'ok' : 'afwijking';
}

const NL_TIJD = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Europe/Amsterdam', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
});

function moment(iso: string): { dag: string; tijd: string } {
    const [dag, tijd] = NL_TIJD.format(new Date(iso)).split(' ');
    return { dag, tijd };
}

export function toonTemp(temp: number): string {
    return `${String(temp).replace('.', ',')}°C`;
}

/** Eén meting zoals die in het logboek en dossier staat. */
export function entryVan(m: HaccpMeting, klusDag?: string): HaccpLogEntry {
    const { dag, tijd } = moment(m.created_at);
    const afwijking = !!m.anomaly || (!!m.status && m.status !== 'ok');
    return {
        at: klusDag !== undefined && dag !== klusDag ? `${dag.slice(8)}-${dag.slice(5, 7)} ${tijd}` : tijd,
        val: m.temp == null ? m.notitie?.trim() || 'Afgevinkt' : toonTemp(Number(m.temp)),
        status: afwijking ? 'afwijking' : m.temp == null ? 'genoteerd' : 'ok',
        by: m.chef?.trim() || '—',
        ...(m.anomaly ? { anomaly: m.anomaly } : {}),
        recordId: m.id,
    };
}

const opTijd = (a: HaccpMeting, b: HaccpMeting) => a.created_at.localeCompare(b.created_at) || a.id - b.id;

/** Opgeslagen metingen terug bij hun controle. Bij twee metingen telt de laatste. */
export function metingenBijPlan(checks: HaccpCheck[], metingen: HaccpMeting[], klusDag?: string): Record<string, HaccpLogEntry> {
    const uit: Record<string, HaccpLogEntry> = {};
    for (const m of metingen.filter(isEchteMeting).sort(opTijd)) {
        const check = checks.find((c) => c.id === m.plan_item_id && c.label === m.wat);
        if (check) uit[check.id] = entryVan(m, klusDag);
    }
    return uit;
}

export interface Dossier {
    regels: { check: HaccpCheck; entry: HaccpLogEntry | null }[];
    ingevuld: number;
    nietIngevuld: number;
    afwijkingen: number;
}

/** Naast elke controle de eigen meting, of niets. Er komt nooit iets bij. */
export function maakDossier(checks: HaccpCheck[], logEntries: Record<string, HaccpLogEntry>): Dossier {
    /* Een gemeten controle blijft staan, ook als iemand hem daarna uitvinkt. */
    const regels = checks.map((check) => ({ check, entry: logEntries[check.id] ?? null })).filter((r) => r.entry || r.check.enabled !== false);
    const ingevuld = regels.filter((r) => r.entry).length;
    return {
        regels,
        ingevuld,
        nietIngevuld: regels.length - ingevuld,
        afwijkingen: regels.filter((r) => r.entry?.status === 'afwijking').length,
    };
}

/* ── Klussen ─────────────────────────────────────────────── */

export interface KlusRij {
    id: number | string;
    name?: string | null;
    date?: string | null;
    start_time?: string | null;
    guests?: number | null;
    status?: string | null;
    type?: string | null;
    location?: string | null;
}

const KLUS_STATUS: Record<string, string> = { confirmed: 'bevestigd', completed: 'afgerond', cancelled: 'geannuleerd', optie: 'optie' };

export function toonDag(dag: string): string {
    return new Date(`${dag}T12:00:00Z`).toLocaleDateString('nl-NL', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
}

/** Een klus uit de agenda. Wat er niet staat, blijft leeg. */
export function klusUitEvent(e: KlusRij): HaccpEvent {
    const dag = /^\d{4}-\d{2}-\d{2}/.exec(e.date ?? '')?.[0] ?? '';
    const tijd = /^(\d{2}):(\d{2})/.exec(e.start_time ?? '');
    return {
        id: String(e.id),
        title: e.name?.trim() || 'Klus zonder naam',
        date: dag,
        dayLabel: dag ? toonDag(dag) : undefined,
        servingTime: tijd ? `${tijd[1]}:${tijd[2]}` : '',
        servingHour: tijd ? Number(tijd[1]) + Number(tijd[2]) / 60 : null,
        guests: e.guests || null,
        location: e.location?.trim() || undefined,
        type: e.type?.trim() ?? '',
        status: KLUS_STATUS[e.status ?? ''] ?? null,
    };
}

/** "20 gasten · 18:00 · Zakelijk", zonder wat onbekend is. */
export function klusRegel(e: HaccpEvent, ...rest: (string | null | undefined)[]): string {
    return [e.guests ? `${e.guests} ${e.guests === 1 ? 'gast' : 'gasten'}` : null, e.servingTime, ...rest].filter(Boolean).join(' · ');
}

/** Oude bewaarde plannen zijn op vijf voorbeeldgerechten (d1 t/m d5) gemaakt. */
export function planBruikbaar(items: HaccpCheck[] | null | undefined): items is HaccpCheck[] {
    return Array.isArray(items) && items.length > 0 && !items.some((c) => (c.dishIds ?? []).some((id) => /^d\d+$/.test(id)));
}

/* ── Archief ─────────────────────────────────────────────── */

export interface ArchiefDossier {
    id: string;
    event: HaccpEvent;
    checks: HaccpCheck[];
    logEntries: Record<string, HaccpLogEntry>;
}

/** Eén dossier per klus; metingen zonder klus staan per dag bij elkaar. Nieuwste eerst. */
export function archiefUitMetingen(metingen: HaccpMeting[], klussen: HaccpEvent[]): ArchiefDossier[] {
    const groepen = new Map<string, HaccpMeting[]>();
    for (const m of metingen.filter(isEchteMeting).sort(opTijd)) {
        const sleutel = m.event_id == null ? `dag-${moment(m.created_at).dag}` : `klus-${m.event_id}`;
        groepen.set(sleutel, [...(groepen.get(sleutel) ?? []), m]);
    }
    return [...groepen]
        .map(([id, rijen]) => {
            const dag = moment(rijen[0].created_at).dag;
            const event = klussen.find((k) => `klus-${k.id}` === id)
                ?? klusUitEvent({ id, name: id.startsWith('dag-') ? 'Losse metingen' : 'Verwijderde klus', date: dag });
            return {
                id,
                event,
                checks: rijen.map((m) => ({
                    id: `m${m.id}`, dishIds: [], type: m.check_type ?? '', label: m.wat?.trim() || 'Meting zonder omschrijving',
                    target: '', time: '', hour: 0, risk: 'laag' as const, enabled: true,
                })),
                logEntries: Object.fromEntries(rijen.map((m) => [`m${m.id}`, entryVan(m, event.date)])),
            };
        })
        .sort((a, b) => b.event.date.localeCompare(a.event.date));
}

/* ── Trends en uitschieters ──────────────────────────────── */

export interface HaccpTrendRow {
    check_type: string;
    wat: string;
    total_checks: number;
    ok_count: number;
    deviation_count: number;
    anomaly_count: number;
    avg_temp: number | null;
    min_temp: number | null;
    max_temp: number | null;
    last_check_at: string;
    deviation_pct: number;
}

export function trendsUitMetingen(metingen: HaccpMeting[]): HaccpTrendRow[] {
    const groepen = new Map<string, HaccpMeting[]>();
    for (const m of metingen.filter(isEchteMeting).sort(opTijd)) {
        const sleutel = JSON.stringify([m.check_type ?? '', m.wat ?? '']);
        groepen.set(sleutel, [...(groepen.get(sleutel) ?? []), m]);
    }
    return [...groepen.values()]
        .map((rijen) => {
            const temps = rijen.filter((m) => m.temp != null).map((m) => Number(m.temp));
            const afwijkend = rijen.filter((m) => m.status && m.status !== 'ok').length;
            return {
                check_type: rijen[0].check_type ?? '',
                wat: rijen[0].wat ?? '',
                total_checks: rijen.length,
                ok_count: rijen.length - afwijkend,
                deviation_count: afwijkend,
                anomaly_count: rijen.filter((m) => m.anomaly).length,
                avg_temp: temps.length ? Math.round((temps.reduce((s, t) => s + t, 0) / temps.length) * 10) / 10 : null,
                min_temp: temps.length ? Math.min(...temps) : null,
                max_temp: temps.length ? Math.max(...temps) : null,
                last_check_at: rijen[rijen.length - 1].created_at,
                deviation_pct: Math.round((afwijkend / rijen.length) * 100),
            };
        })
        .sort((a, b) => b.deviation_pct - a.deviation_pct || b.total_checks - a.total_checks);
}

export interface Uitschieter {
    isAnomaly: boolean;
    zScore: number;
    mean: number;
    stddev: number;
    n: number;
}

/**
 * Ligt deze temperatuur ver van de eigen eerdere metingen? De databasefunctie
 * detect_haccp_anomaly telt de vanzelf aangemaakte 0,0-rijen mee, dus rekenen
 * we het hier na over echte metingen. Onder de tien metingen zeggen we niets.
 */
export function afwijkingVanGemiddelde(temp: number, eerdere: HaccpMeting[]): Uitschieter | null {
    const temps = eerdere.filter((m) => isEchteMeting(m) && m.temp != null).map((m) => Number(m.temp));
    const n = temps.length;
    if (n < 10) return null;
    const mean = temps.reduce((s, t) => s + t, 0) / n;
    const stddev = Math.sqrt(temps.reduce((s, t) => s + (t - mean) ** 2, 0) / n);
    if (stddev === 0) return null;
    const zScore = (temp - mean) / stddev;
    return { isAnomaly: Math.abs(zScore) > 2, zScore, mean, stddev, n };
}
