/**
 * Kamer 10 · Cijfers (fase 2). Alles is software; Claude schrijft alleen vijf
 * zinnen bij het weekrapport. Een btw-aangifte dien jij zelf in.
 *
 * - Omzetteller: één omzet per dag, kassa en online apart benoemd.
 * - Weekrapporteur: het maandagrapport. De getallen komen van software; de
 *   zinnen mogen alleen getallen noemen die in die getallen staan.
 * - Btw-klaarzetter: het btw-concept van het kwartaal, uit de bestaande
 *   aangifteberekening (computeBtwAangifte). Ingediend blijft altijd false.
 * - Cijferkeurder: telt alles na.
 */
import type { BtwAangifteRubrieken, KassaRegel } from '@/lib/financeAnalytics';
import { getallenIn, normaalGetal, VEILIG, invoer, type VraagKamer } from './claude';
import type { Oordeel } from '../hotel/reviewers';

const rond = (n: number) => Math.round(n * 100) / 100;

/* ── Omzetteller ─────────────────────────────────────────────────────────── */

export interface DagOmzet { datum: string; kassaIncl: number; onlineIncl: number; totaalIncl: number; bronnen: string[] }

/** Zuiver: regels (excl. btw + btw) → omzet incl. btw per dag. Webshop = online, de rest = kassa. */
export function omzetPerDag(regels: KassaRegel[]): DagOmzet[] {
    const m = new Map<string, DagOmzet>();
    for (const r of regels) {
        const d = m.get(r.datum) ?? { datum: r.datum, kassaIncl: 0, onlineIncl: 0, totaalIncl: 0, bronnen: [] };
        const incl = r.omzet + r.btw;
        if (r.bron === 'webshop') d.onlineIncl += incl;
        else d.kassaIncl += incl;
        const bron = r.bron ?? 'kassa_oud';
        if (!d.bronnen.includes(bron)) d.bronnen.push(bron);
        m.set(r.datum, d);
    }
    return [...m.values()]
        .map((d) => ({ ...d, kassaIncl: rond(d.kassaIncl), onlineIncl: rond(d.onlineIncl), totaalIncl: rond(d.kassaIncl + d.onlineIncl) }))
        .sort((a, b) => a.datum.localeCompare(b.datum));
}

/* ── Weekrapporteur ──────────────────────────────────────────────────────── */

export interface WeekCijfers {
    week: string;
    omzetIncl: number;
    kassaIncl: number;
    onlineIncl: number;
    dagen: number;
    /** Marge in euro, als bekend; anders null ("onbekend"). */
    margeEur: number | null;
    aiKostenEur: number;
    /** Geschatte tijdwinst in minuten per ketting; null = onbekend. */
    tijdwinstMin: number | null;
}

export function weekCijfers(week: string, dagen: DagOmzet[], extra: { margeEur?: number | null; aiKostenEur: number; tijdwinstMin?: number | null }): WeekCijfers {
    const kassa = rond(dagen.reduce((s, d) => s + d.kassaIncl, 0));
    const online = rond(dagen.reduce((s, d) => s + d.onlineIncl, 0));
    return {
        week, kassaIncl: kassa, onlineIncl: online, omzetIncl: rond(kassa + online), dagen: dagen.length,
        margeEur: extra.margeEur ?? null, aiKostenEur: rond(extra.aiKostenEur), tijdwinstMin: extra.tijdwinstMin ?? null,
    };
}

export const WEEK_SYSTEEM = `Je bent de Weekrapporteur van Hop & Bites. Je schrijft precies vijf korte Nederlandse zinnen bij de cijfers van vorige week, voor Mathijs.

# REGELS
- Noem alleen getallen die letterlijk in de cijfers staan. Reken niets uit en schat niets.
- Staat een getal op null, zeg dan "onbekend".
- Bedragen als €1.234,50. Geen procenten die er niet staan.
- Geen adviezen over personeel of prijzen; alleen wat er gebeurde.
- ${VEILIG}

# ANTWOORD
Alleen één JSON-object, zonder markdown: { "zinnen": [string, string, string, string, string] }`;

export function weekVraag(c: WeekCijfers): string {
    return `De cijfers van week ${c.week}:\n${invoer(c)}`;
}

/** Zonder AI: vijf vaste zinnen. Altijd goed, gratis. */
export function weekZinnenZonderAi(c: WeekCijfers): string[] {
    const e = (n: number) => `€${n.toLocaleString('nl-NL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    return [
        `De omzet was ${e(c.omzetIncl)} over ${c.dagen} dagen.`,
        `Daarvan kwam ${e(c.kassaIncl)} uit de kassa en ${e(c.onlineIncl)} online.`,
        c.margeEur === null ? 'De marge is onbekend.' : `De marge was ${e(c.margeEur)}.`,
        `De AI kostte ${e(c.aiKostenEur)}.`,
        c.tijdwinstMin === null ? 'De tijdwinst is onbekend.' : `De kettingen bespaarden ${c.tijdwinstMin} minuten.`,
    ];
}

export async function schrijfWeekZinnen(c: WeekCijfers, vraag?: VraagKamer): Promise<{ zinnen: string[]; kostenCents: number; ai: boolean }> {
    if (!vraag) return { zinnen: weekZinnenZonderAi(c), kostenCents: 0, ai: false };
    const r = await vraag({ systeem: WEEK_SYSTEEM, vraag: weekVraag(c), maxTokens: 600 });
    const z = (r.json as { zinnen?: unknown } | null)?.zinnen;
    const zinnen = Array.isArray(z) ? z.filter((x): x is string => typeof x === 'string').slice(0, 5) : [];
    /* Noemt de AI een getal dat er niet staat, dan de vaste zinnen. */
    if (zinnen.length !== 5 || zinnenMetVreemdGetal(zinnen, c).length) return { zinnen: weekZinnenZonderAi(c), kostenCents: r.kostenCents, ai: false };
    return { zinnen, kostenCents: r.kostenCents, ai: true };
}

/** Getallen in de zinnen die niet in de cijfers staan (de week-aanduiding telt mee). */
export function zinnenMetVreemdGetal(zinnen: string[], c: WeekCijfers): string[] {
    const toegestaan = new Set<string>([
        ...getallenIn(c.week),
        ...[c.omzetIncl, c.kassaIncl, c.onlineIncl, c.dagen, c.margeEur, c.aiKostenEur, c.tijdwinstMin]
            .filter((n): n is number => typeof n === 'number').map((n) => normaalGetal(String(n))),
        '5',
    ]);
    return zinnen.filter((z) => getallenIn(z).some((g) => !toegestaan.has(g)));
}

/* ── Btw-klaarzetter ─────────────────────────────────────────────────────── */

export interface BtwConcept {
    kwartaal: string;
    omzetHoog: number;
    omzetLaag: number;
    verschuldigd: number;
    voorbelasting: number;
    teBetalen: number;
    gatenBedrag: number;
    onbevestigdeBonnen: number;
    ingediend: false;
}

export function btwConcept(kwartaal: string, r: BtwAangifteRubrieken): BtwConcept {
    return {
        kwartaal,
        omzetHoog: rond(r.rubriek_1a.omzet),
        omzetLaag: rond(r.rubriek_1b.omzet),
        verschuldigd: rond(r.rubriek_5a),
        voorbelasting: rond(r.rubriek_5b),
        teBetalen: rond(r.saldo),
        gatenBedrag: rond(r.gaten_bedrag),
        onbevestigdeBonnen: r.voorbelasting_onbevestigd_count,
        ingediend: false,
    };
}

/* ── Cijferkeurder ───────────────────────────────────────────────────────── */

export function cijferkeurder(w: { dagen?: DagOmzet[]; week?: WeekCijfers; zinnen?: string[]; btw?: BtwConcept; btwControle?: number }): Oordeel {
    const p: string[] = [];
    for (const d of w.dagen ?? []) {
        if (Math.abs(d.kassaIncl + d.onlineIncl - d.totaalIncl) > 0.01) p.push(`${d.datum}: kassa plus online is niet het dagtotaal.`);
    }
    if (w.week && w.dagen) {
        const som = rond(w.dagen.reduce((s, d) => s + d.totaalIncl, 0));
        if (Math.abs(som - w.week.omzetIncl) > 0.01) p.push('Het weektotaal is niet de som van de dagen.');
    }
    if (w.week && w.zinnen) {
        const vreemd = zinnenMetVreemdGetal(w.zinnen, w.week);
        if (vreemd.length) p.push(`Een zin noemt een getal dat niet in de cijfers staat: “${vreemd[0]}”.`);
    }
    if (w.btw) {
        if (w.btw.ingediend !== false) p.push('Het btw-concept staat als ingediend. Dat doe jij.');
        if (Math.abs(w.btw.verschuldigd - w.btw.voorbelasting - w.btw.teBetalen) > 0.01) p.push('Het btw-concept telt niet op: verschuldigd min voorbelasting is niet het saldo.');
        if (typeof w.btwControle === 'number' && Math.abs(w.btwControle - w.btw.teBetalen) > 0.01) p.push('Het btw-concept wijkt af van de som van de bonnen, facturen en verkopen.');
    }
    return { goed: p.length === 0, punten: p };
}
