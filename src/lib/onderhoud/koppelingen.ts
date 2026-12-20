/**
 * Koppelingwachter: werkt elke koppeling nog, vóórdat iets stil uitvalt?
 *
 *   Gmail     per koppeling een nieuwe toegangssleutel vragen (gratis). Lukt dat
 *             niet omdat Google hem introk: rood, opnieuw koppelen.
 *   Gemini    de lijst met modellen opvragen (gratis, maakt geen beeld).
 *   Elings    één verzoek naar hun winkel (products.json, één product).
 *   Metricool nog niet gekoppeld: grijs. Staat er een sleutel, dan oranje
 *             "nog niet getest" tot chat 6 de koppeling bouwt.
 *
 * Software, geen AI. Draait elke ochtend (cron koppelingwachter), de uitslag
 * staat in cron_runs.uitslag.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { gmailToegang } from '@/lib/souschef/gmailServer';
import { ELINGS_WINKEL } from '@/lib/kantoor/elings';

export type KoppelKleur = 'groen' | 'oranje' | 'rood' | 'grijs';

export interface Koppeling { naam: 'Gmail' | 'Gemini' | 'Elings' | 'Metricool'; kleur: KoppelKleur; zin: string; wie?: string }

/** Zuiver: antwoord van Google op de modellenlijst. */
export function oordeelGemini(status: number | null): Pick<Koppeling, 'kleur' | 'zin'> {
    if (status === null) return { kleur: 'oranje', zin: 'Google gaf geen antwoord (netwerk). Morgen opnieuw.' };
    if (status === 200) return { kleur: 'groen', zin: 'Sleutel werkt.' };
    if (status === 400 || status === 401 || status === 403) return { kleur: 'rood', zin: `Sleutel geweigerd (HTTP ${status}). Maak een nieuwe in Google AI Studio.` };
    if (status === 429) return { kleur: 'oranje', zin: 'Te veel verzoeken of tegoed op (HTTP 429).' };
    return { kleur: 'oranje', zin: `Google gaf HTTP ${status}.` };
}

/** Zuiver: antwoord van de Elings-winkel. */
export function oordeelElings(status: number | null, heeftProducten: boolean): Pick<Koppeling, 'kleur' | 'zin'> {
    if (status === null) return { kleur: 'oranje', zin: 'De winkel gaf geen antwoord (netwerk). Morgen opnieuw.' };
    if (status === 200 && heeftProducten) return { kleur: 'groen', zin: 'Winkel bereikbaar, producten leesbaar.' };
    if (status === 200) return { kleur: 'rood', zin: 'Winkel bereikbaar, maar de productlijst ziet er anders uit. De Elings-ophaler moet mee.' };
    if (status === 429) return { kleur: 'oranje', zin: 'De winkel vraagt om rust (HTTP 429).' };
    return { kleur: 'rood', zin: `De winkel gaf HTTP ${status}.` };
}

/** Zuiver: de Gmail-uitslag van één koppeling. */
export function oordeelGmail(t: { ok: true; email: string | null } | { ok: false; reden: string } | { fout: string }): Pick<Koppeling, 'kleur' | 'zin'> {
    if ('fout' in t) return { kleur: 'oranje', zin: `Google gaf geen antwoord: ${t.fout}. Morgen opnieuw.` };
    if (t.ok === true) return { kleur: 'groen', zin: 'Toegang werkt.' };
    if (t.reden === 'verlopen') return { kleur: 'rood', zin: 'Google heeft de toegang ingetrokken. Koppel Gmail opnieuw (Instellingen → Koppelingen).' };
    if (t.reden === 'niet_ingesteld') return { kleur: 'rood', zin: 'Google-instellingen ontbreken op de server.' };
    return { kleur: 'rood', zin: 'Gmail is niet (meer) gekoppeld.' };
}

type Haal = (url: string, init?: RequestInit) => Promise<Response>;

async function status(haal: Haal, url: string, init?: RequestInit): Promise<{ status: number | null; json: unknown }> {
    try {
        const r = await haal(url, { ...init, signal: AbortSignal.timeout(10_000) });
        return { status: r.status, json: await r.json().catch(() => null) };
    } catch {
        return { status: null, json: null };
    }
}

export async function controleerKoppelingen(svc: SupabaseClient, haal: Haal = fetch): Promise<Koppeling[]> {
    const uit: Koppeling[] = [];

    /* Gmail: elke koppeling apart. */
    const { data: rijen } = await svc.from('google_koppelingen').select('user_id, organization_id, email');
    if (!rijen || rijen.length === 0) uit.push({ naam: 'Gmail', kleur: 'rood', zin: 'Er is geen Gmail gekoppeld.' });
    for (const r of rijen ?? []) {
        const t = await gmailToegang(svc, r.user_id as string, r.organization_id as string).catch((e: unknown) => ({ fout: e instanceof Error ? e.message : 'onbekend' }));
        uit.push({ naam: 'Gmail', ...oordeelGmail(t), wie: (r.email as string | null) ?? undefined });
    }

    /* Gemini: alleen de modellenlijst, kost niets. */
    const sleutel = process.env.GEMINI_API_KEY;
    if (!sleutel) uit.push({ naam: 'Gemini', kleur: 'rood', zin: 'Geen GEMINI_API_KEY op de server.' });
    else {
        const g = await status(haal, 'https://generativelanguage.googleapis.com/v1beta/models?pageSize=1', { headers: { 'x-goog-api-key': sleutel } });
        uit.push({ naam: 'Gemini', ...oordeelGemini(g.status) });
    }

    /* Elings: één product, één verzoek. */
    const e = await status(haal, `${ELINGS_WINKEL}/products.json?limit=1`);
    const heeft = !!e.json && Array.isArray((e.json as { products?: unknown }).products);
    uit.push({ naam: 'Elings', ...oordeelElings(e.status, heeft) });

    /* Metricool: nog te koppelen (chat 6). */
    uit.push(process.env.METRICOOL_API_TOKEN
        ? { naam: 'Metricool', kleur: 'oranje', zin: 'Sleutel staat erop, maar de koppeling wordt nog niet getest.' }
        : { naam: 'Metricool', kleur: 'grijs', zin: 'Nog niet gekoppeld.' });

    return uit;
}
