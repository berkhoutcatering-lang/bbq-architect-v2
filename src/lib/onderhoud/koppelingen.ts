/**
 * Koppelingwachter: werkt elke koppeling nog, vóórdat iets stil uitvalt?
 *
 *   Gmail     per koppeling een nieuwe toegangssleutel vragen (gratis). Lukt dat
 *             niet omdat Google hem introk: rood, opnieuw koppelen.
 *   Gemini    de lijst met modellen opvragen (gratis, maakt geen beeld).
 *   Elings    één verzoek naar hun winkel (products.json, één product).
 *   myPOS     de pinbetalingen via de koppeling van de laatste 7 dagen: drie mislukt op rij
 *             is rood. Een kaart die de bank weigert telt niet: dan werkt de koppeling juist.
 *             Er gaat geen betaling of verzoek naar myPOS.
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

export interface Koppeling { naam: 'Gmail' | 'Gemini' | 'Elings' | 'Metricool' | 'myPOS'; kleur: KoppelKleur; zin: string; wie?: string }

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

interface Pinrij { stand: string; mypos_status: string | null; created_at: string; mypos_reden?: string | null }
const pinGrens = (nu: Date) => new Date(nu.getTime() - 7 * 86_400_000);
/**
 * Zuiver: de pinbetalingen via de koppeling, nieuwste eerst. Afgebroken telt niet: dat deed iemand zelf. Een geweigerde kaart
 * (Rejected) ook niet. Alleen de laatste 7 dagen: pint de winkel met de hand, dan komt er niets bij en blijft een oude fout niet rood.
 */
export function oordeelMypos(rijen: Pinrij[], nu = new Date()): Pick<Koppeling, 'kleur' | 'zin'> {
    const af = rijen.filter((r) => new Date(r.created_at) >= pinGrens(nu) && (r.stand === 'gelukt' || (r.stand === 'mislukt' && r.mypos_status !== 'Rejected')));
    if (af.length === 0) return { kleur: 'grijs', zin: 'Al even geen pinbetaling via de koppeling.' };
    const opRij = af.findIndex((r) => r.stand === 'gelukt');
    const mis = opRij === -1 ? af.length : opRij;
    if (mis >= 3) {
        const goed = opRij === -1 ? null : new Date(af[opRij].created_at).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', timeZone: 'Europe/Amsterdam' });
        /* 401 of 403: de kassa komt er wel in, maar mag geen betaling sturen. Dat zet alleen myPOS recht. */
        const geweigerd = /^40[13]\b/.test(af[0].mypos_reden ?? '') ? ' myPOS weigert de opdrachten van de kassa: laat myPOS de koppeling van je winkel nakijken.' : '';
        return { kleur: 'rood', zin: `De laatste ${mis}${opRij === -1 ? ' of meer' : ''} pinbetalingen via de kassa mislukten${goed ? `; de laatste gelukte was op ${goed}` : ''}. Je tikt het bedrag nu zelf in op de myPOS.${geweigerd}` };
    }
    return mis > 0 ? { kleur: 'oranje', zin: `De laatste ${mis === 1 ? 'pinbetaling' : `${mis} pinbetalingen`} via de kassa mislukte${mis === 1 ? '' : 'n'}.` } : { kleur: 'groen', zin: 'De laatste pinbetaling via de kassa lukte.' };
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

    /* myPOS: alleen kijken naar wat er al gebeurde. */
    const { data: pin, error: pinFout } = await svc.from('toonbank_pinbetalingen').select('stand, mypos_status, mypos_reden, created_at').gte('created_at', pinGrens(new Date()).toISOString()).order('created_at', { ascending: false }).limit(200);
    if (!pinFout) uit.push({ naam: 'myPOS', ...oordeelMypos((pin ?? []) as Pinrij[]) });

    /* Metricool: nog te koppelen (chat 6). */
    uit.push(process.env.METRICOOL_API_TOKEN
        ? { naam: 'Metricool', kleur: 'oranje', zin: 'Sleutel staat erop, maar de koppeling wordt nog niet getest.' }
        : { naam: 'Metricool', kleur: 'grijs', zin: 'Nog niet gekoppeld.' });

    return uit;
}
