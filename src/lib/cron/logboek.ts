/**
 * Logboek van de geplande taken (Vercel Cron).
 *
 * Elke taak schrijft na afloop één regel in `cron_runs`: wanneer hij liep, hoe
 * lang, of het lukte en zo niet waarom. Zo ziet de conciërge per taak wanneer
 * hij voor het laatst liep, en valt een taak die stil faalt niet meer weg.
 *
 * Het logboek mag een taak nooit breken: lukt het schrijven niet, dan gaat de
 * taak gewoon door. Een mislukte taak komt ook als console.error in de
 * Vercel-logs, zodat hij bij de runtimefouten verschijnt.
 */
import { createServiceSupabase } from '@/lib/supabase-server';

export interface Oordeel { gelukt: boolean; melding: string | null }

/** Zuiver: leest uit status en antwoord of de taak gelukt is. */
export function beoordeel(status: number, antwoord: unknown): Oordeel {
    const a = (antwoord && typeof antwoord === 'object' ? antwoord : {}) as Record<string, unknown>;
    const fout = typeof a.error === 'string' ? a.error : null;
    if (status >= 400) return { gelukt: false, melding: fout ?? `HTTP ${status}` };
    /* Wat er mislukte en waarom. Dat gaat voor het kale "ok: false": een taak stuurt die twee vaak samen. */
    const mislukt = typeof a.mislukt === 'number' ? a.mislukt : 0;
    const fouten = Array.isArray(a.fouten) ? a.fouten.filter((f): f is string => typeof f === 'string') : [];
    const totaal = typeof a.gebruikers === 'number' ? ` van ${a.gebruikers}` : '';
    const waarom = mislukt > 0 ? `${mislukt}${totaal} mislukt${fouten.length ? `: ${fouten.join('; ')}` : ''}` : null;
    if (a.ok === false) return { gelukt: false, melding: fout ?? waarom ?? 'ok: false' };
    if (waarom) return { gelukt: false, melding: waarom };
    return { gelukt: true, melding: null };
}

/** Geen echte run: een aanroep zonder geldig geheim (bots, verkeerde header). */
function isAfgewezen(status: number): boolean {
    return status === 401 || status === 403;
}

async function schrijf(rij: Record<string, unknown>): Promise<void> {
    try {
        const { error } = await createServiceSupabase().from('cron_runs').insert(rij);
        if (error) console.warn('[cron-logboek] schrijven mislukt:', error.message);
    } catch (e) {
        console.warn('[cron-logboek] schrijven mislukt:', e instanceof Error ? e.message : e);
    }
}

/** Wikkel een cron-handler: na afloop één regel in het logboek. */
export function metLogboek<R extends Request>(taak: string, handler: (req: R) => Promise<Response>): (req: R) => Promise<Response> {
    return async (req: R) => {
        const gestart = new Date();
        let antwoord: Response;
        try {
            antwoord = await handler(req);
        } catch (e) {
            const melding = e instanceof Error ? e.message : 'onbekende fout';
            console.error(`[cron/${taak}] mislukt:`, melding);
            await schrijf({ taak, gestart_at: gestart.toISOString(), klaar_at: new Date().toISOString(), gelukt: false, http_status: 500, melding });
            throw e;
        }
        if (isAfgewezen(antwoord.status)) return antwoord;

        const inhoud = await antwoord.clone().json().catch(() => null);
        const { gelukt, melding } = beoordeel(antwoord.status, inhoud);
        if (!gelukt) console.error(`[cron/${taak}] mislukt:`, melding);
        await schrijf({
            taak,
            gestart_at: gestart.toISOString(),
            klaar_at: new Date().toISOString(),
            gelukt,
            http_status: antwoord.status,
            melding,
            uitslag: inhoud,
        });
        return antwoord;
    };
}
