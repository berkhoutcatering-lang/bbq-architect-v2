/**
 * Kostenteller: wat kost elke AI-aanroep, per ketting en per dag?
 *
 * Elke betaalde aanroep in het kantoor gaat via `boekKosten` (of via
 * `metKosten` eromheen). Die schrijft één regel in `ai_usage` met de ketting en
 * de klus erbij, en de exacte prijs in euro's in metadata.kosten_eur (een
 * aanroep van een fractie van een cent zou in hele centen als 0 tellen).
 *
 * Geen vast dagbudget (Mathijs, 20 dec 2026: "verschilt per dag, maar er moet
 * niet 50 euro boem weg zijn"). Wel twee grenzen:
 *   oranje  een ketting kost vandaag meer dan 3× zijn daggemiddelde (14 dagen)
 *           en minstens € 0,50: seintje, hij loopt door
 *   rood    alles samen vandaag ≥ NOODREM_EUR: de volgende aanroep stopt
 *           (NoodremFout) en er komt een melding "mag hij door?"
 *
 * Zuiver waar het kan; de database-stukjes krijgen hun client mee.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { estimateAiCostEur } from '@/lib/aiCost';
import { alles, type Antwoord } from '@/lib/alles';

/** Noodrem: zoveel mag alles samen op één dag kosten. Eén getal, aan te passen. */
export const NOODREM_EUR = 10;
/** Oranje: zoveel keer het gemiddelde, en minstens dit bedrag. */
export const PIEK_FACTOR = 3;
export const PIEK_MIN_EUR = 0.5;

/** Aanroepen zonder ketting: de gewone app (souschef, offertes, chat). */
export const OVERIG = 'overig (app)';

const USD_NAAR_EUR = 0.93;

/**
 * Gemini-beelden in dollar per gemaakt beeld (ai.google.dev/pricing, dec 2026).
 * Gemini 3 Pro Image: $0,134 tot en met 2K, $0,24 bij 4K.
 * Gemini 3.1 Flash Image: $0,045 (512) · $0,067 (1K) · $0,101 (2K) · $0,151 (4K).
 * Nano Banana 3: $0,0336 (512 en 1K) · $0,0504 (2K) · $0,1134 (4K).
 */
const GEMINI_BEELD_USD: Record<string, Record<'512' | '1K' | '2K' | '4K', number>> = {
    'gemini-3-pro-image': { '512': 0.134, '1K': 0.134, '2K': 0.134, '4K': 0.24 },
    'gemini-3.1-flash-image': { '512': 0.045, '1K': 0.067, '2K': 0.101, '4K': 0.151 },
    'gemini-nano-banana-3': { '512': 0.0336, '1K': 0.0336, '2K': 0.0504, '4K': 0.1134 },
};
/** Ingaande tekst en beelden bij Gemini: klein, één vast tarief per miljoen tokens. */
const GEMINI_INVOER_USD_PER_M: Record<string, number> = { 'gemini-3-pro-image': 2, 'gemini-3.1-flash-image': 0.5, 'gemini-nano-banana-3': 1.5 };

export type Beeldmaat = '512' | '1K' | '2K' | '4K';

/** Prijs van een Claude-aanroep in euro's, uit het verbruik dat de API teruggeeft. */
export function prijsClaude(model: string, usage: { input_tokens?: number | null; output_tokens?: number | null; cache_read_input_tokens?: number | null; cache_creation_input_tokens?: number | null }): number {
    return estimateAiCostEur({
        model,
        tokens_input: usage.input_tokens ?? 0,
        tokens_output: usage.output_tokens ?? 0,
        tokens_cache_read: usage.cache_read_input_tokens ?? 0,
        tokens_cache_creation: usage.cache_creation_input_tokens ?? 0,
    });
}

/** Prijs van een Gemini-beeldaanroep in euro's. Onbekend model: het duurste tarief (liever te hoog dan te laag). */
export function prijsGemini(model: string, o: { beelden: number; maat?: Beeldmaat; invoerTokens?: number }): number {
    const sleutel = Object.keys(GEMINI_BEELD_USD).sort((a, b) => b.length - a.length).find((k) => model.startsWith(k)) ?? 'gemini-3-pro-image';
    const perBeeld = GEMINI_BEELD_USD[sleutel][o.maat ?? '1K'];
    const invoer = ((o.invoerTokens ?? 0) * (GEMINI_INVOER_USD_PER_M[sleutel] ?? 2)) / 1_000_000;
    return (o.beelden * perBeeld + invoer) * USD_NAAR_EUR;
}

/* ── Per ketting per dag ──────────────────────────────────────────────── */

export interface KostenRij { ketting: string | null; created_at: string; cost_eur_cents: number | null; metadata: { kosten_eur?: number | string } | null }

/** Dag in Amsterdam (JJJJ-MM-DD) van een tijdstip. */
export function amsterdamDag(iso: string | Date): string {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Amsterdam', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
}

/** Exacte kosten van een regel: uit metadata als die er is, anders de hele centen. */
export function eurVan(r: KostenRij): number {
    const m = r.metadata?.kosten_eur;
    const exact = typeof m === 'string' ? Number(m) : m;
    return typeof exact === 'number' && Number.isFinite(exact) ? exact : (r.cost_eur_cents ?? 0) / 100;
}

export interface KettingDag { ketting: string; dag: string; eur: number; aanroepen: number }

/** Zuiver: regels → kosten per ketting per dag. */
export function perKettingPerDag(rijen: KostenRij[]): KettingDag[] {
    const m = new Map<string, KettingDag>();
    for (const r of rijen) {
        const ketting = r.ketting || OVERIG;
        const dag = amsterdamDag(r.created_at);
        const k = `${ketting}|${dag}`;
        const oud = m.get(k) ?? { ketting, dag, eur: 0, aanroepen: 0 };
        oud.eur += eurVan(r);
        oud.aanroepen += 1;
        m.set(k, oud);
    }
    return [...m.values()].sort((a, b) => b.dag.localeCompare(a.dag) || b.eur - a.eur);
}

export interface Piek { ketting: string; vandaagEur: number; gemiddeldEur: number }

/** Zuiver: welke ketting kost vandaag opvallend veel? Het gemiddelde is over de 14 dagen vóór vandaag. */
export function pieken(rijen: KettingDag[], vandaag: string): Piek[] {
    const kettingen = [...new Set(rijen.map((r) => r.ketting))];
    const uit: Piek[] = [];
    for (const k of kettingen) {
        const nu = rijen.find((r) => r.ketting === k && r.dag === vandaag)?.eur ?? 0;
        const eerder = rijen.filter((r) => r.ketting === k && r.dag < vandaag);
        const gem = eerder.reduce((s, r) => s + r.eur, 0) / 14;
        if (nu >= PIEK_MIN_EUR && nu > PIEK_FACTOR * gem) uit.push({ ketting: k, vandaagEur: nu, gemiddeldEur: gem });
    }
    return uit;
}

/* ── Boeken en de noodrem ─────────────────────────────────────────────── */

export class NoodremFout extends Error {
    constructor(public readonly vandaagEur: number) {
        super(`Noodrem: vandaag al € ${vandaagEur.toFixed(2)} aan AI uitgegeven (grens € ${NOODREM_EUR}). De ketting wacht op jouw akkoord.`);
        this.name = 'NoodremFout';
    }
}

/** Wat alles samen vandaag (Amsterdam) al kostte. */
export async function vandaagUitgegeven(svc: SupabaseClient, nu = new Date()): Promise<number> {
    const sinds = new Date(nu.getTime() - 26 * 3600_000).toISOString();
    const { data, error } = await alles<KostenRij>((a, b) => svc.from('ai_usage').select('ketting, created_at, cost_eur_cents, metadata').gte('created_at', sinds).order('id').range(a, b) as unknown as Antwoord<KostenRij>);
    if (error) throw new Error(`Kostenteller: ${error.message}`);
    const dag = amsterdamDag(nu);
    return data.filter((r) => amsterdamDag(r.created_at) === dag).reduce((s, r) => s + eurVan(r), 0);
}

/**
 * Vóór een betaalde aanroep in een ketting: staat de noodrem erop? Dan een
 * melding (één per dag) en een NoodremFout. `doorTot`: Mathijs gaf voor vandaag
 * akkoord tot dit bedrag (uit de melding).
 */
export async function controleerNoodrem(svc: SupabaseClient, ketting: string, nu = new Date()): Promise<void> {
    const uitgegeven = await vandaagUitgegeven(svc, nu);
    if (uitgegeven < NOODREM_EUR) return;
    const dag = amsterdamDag(nu);
    const { data: akkoord } = await svc.from('onderhoud_meldingen').select('door_tot_eur')
        .eq('soort', 'noodrem').eq('sleutel', `noodrem:${dag}`).maybeSingle();
    const doorTot = Number((akkoord as { door_tot_eur?: number | null } | null)?.door_tot_eur ?? 0);
    if (doorTot > uitgegeven) return;
    await svc.from('onderhoud_meldingen').upsert({
        soort: 'noodrem', sleutel: `noodrem:${dag}`, taak: ketting, kleur: 'rood', status: 'nieuw',
        uitleg: { oorzaak: `Vandaag al € ${uitgegeven.toFixed(2)} aan AI uitgegeven.`, raakt: `De ketting "${ketting}" en alles wat na hem nog AI wil gebruiken staat stil.`, voorstel: 'Kijk bij de kosten welke ketting zoveel kost. Mag hij door, geef dan akkoord.' },
    }, { onConflict: 'sleutel', ignoreDuplicates: true });
    throw new NoodremFout(uitgegeven);
}

export interface Boeking {
    orgId: string;
    ketting: string;
    klus: string;
    model: string;
    eur: number;
    tokensIn?: number;
    tokensUit?: number;
    cacheLezen?: number;
    cacheSchrijven?: number;
    extra?: Record<string, unknown>;
}

/** Eén regel in ai_usage. Breekt nooit de aanroep zelf: mislukt het, dan een waarschuwing in de logs. */
export async function boekKosten(svc: SupabaseClient, b: Boeking): Promise<void> {
    try {
        const { error } = await svc.from('ai_usage').insert({
            organization_id: b.orgId,
            action_type: 'other',
            model: b.model,
            tokens_input: b.tokensIn ?? 0,
            tokens_output: b.tokensUit ?? 0,
            tokens_cache_read: b.cacheLezen ?? 0,
            tokens_cache_creation: b.cacheSchrijven ?? 0,
            cost_eur_cents: Math.round(b.eur * 100),
            ketting: b.ketting,
            klus: b.klus,
            metadata: { ...(b.extra ?? {}), kosten_eur: Number(b.eur.toFixed(6)) },
        });
        if (error) console.warn('[kostenteller] boeken mislukt:', error.message);
    } catch (e) {
        console.warn('[kostenteller] boeken mislukt:', e instanceof Error ? e.message : e);
    }
}

/**
 * Om een Claude-aanroep heen: eerst de noodrem, dan de aanroep, dan boeken.
 *
 *   const r = await metKosten(svc, { orgId, ketting: 'drank', klus: 'smaakschrijver' },
 *       () => anthropic.messages.create({ model, ... }));
 */
export async function metKosten<R extends { model: string; usage?: Parameters<typeof prijsClaude>[1] | null }>(
    svc: SupabaseClient,
    o: { orgId: string; ketting: string; klus: string },
    aanroep: () => Promise<R>,
): Promise<R> {
    await controleerNoodrem(svc, o.ketting);
    const r = await aanroep();
    const u = r.usage ?? {};
    await boekKosten(svc, {
        ...o, model: r.model, eur: prijsClaude(r.model, u),
        tokensIn: u.input_tokens ?? 0, tokensUit: u.output_tokens ?? 0,
        cacheLezen: u.cache_read_input_tokens ?? 0, cacheSchrijven: u.cache_creation_input_tokens ?? 0,
    });
    return r;
}
