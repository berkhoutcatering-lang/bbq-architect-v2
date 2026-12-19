// Eén ophaalronde voor één gebruiker: nieuwe mail binnenhalen en concepten klaarzetten.
import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { GmailToegangFout } from '@/lib/souschef/gmail';
import { schrijfOntbrekendeConcepten } from './concepten';
import { GmailTeDrukFout, type Gmail } from './gmailApi';
import { haalMailOp, hersorteer, type AiKies, type OphaalUitslag } from './ophalen';
import { maakOpslag, maakSlot, type MailSlot } from './opslag';
import { kiesMapMetAi } from './sorteerAi';

/** Concepten pas als alle mail binnen is: tot dan gaat het tegoed bij Google naar ophalen, en een antwoord op een half gesprek heeft geen zin. */
export const conceptenNu = (uitslag: { nogTeDoen: number }, max: number): number => (uitslag.nogTeDoen === 0 ? max : 0);

/** Het werk alleen doen als er geen andere ronde loopt; het slot gaat daarna altijd terug, ook als het werk stukloopt. */
export async function metSlot<T>(slot: MailSlot, ms: number, werk: () => Promise<T>): Promise<T | { bezig: true }> {
    if (!(await slot.claim(ms))) return { bezig: true };
    try {
        return await werk();
    } finally {
        /* Lukt teruggeven niet, dan verloopt het slot vanzelf; de uitslag van het werk telt. */
        await slot.geefVrij().catch((e: unknown) => console.error('[mail/slot]', e instanceof Error ? e.message : e));
    }
}

/**
 * Opnieuw sorteren is extra: mislukt het, dan telt de ophaalronde gewoon en probeert de volgende ronde het weer.
 * Alleen een verbroken koppeling gaat door, want dat moet het scherm weten.
 * Geeft false als Google om rust vroeg: dan vraagt deze ronde Gmail niets meer (ook geen concepten).
 */
export async function probeerHersorteren(werk: () => Promise<{ bekeken: number; verplaatst: number }>): Promise<boolean> {
    try {
        const r = await werk();
        if (r.verplaatst > 0) console.log('[mail/hersorteren]', `${r.verplaatst} van ${r.bekeken} mails naar een ander mapje`);
        return true;
    } catch (e) {
        if (e instanceof GmailToegangFout) throw e;
        console.error('[mail/hersorteren]', e instanceof Error ? e.message : e);
        return !(e instanceof GmailTeDrukFout);
    }
}

export type RondeUitslag = (OphaalUitslag & { concepten: number }) | { bezig: true };

/**
 * `maxMs`: zo lang mag het ophalen in deze aanroep duren. Is er dan nog mail over (de eerste keer, of na een week
 * zonder koppeling), dan zegt `nogTeDoen` hoeveel, en gaat de volgende aanroep verder waar deze ophield.
 * `slotMs`: zo lang houdt deze ronde het slot hooguit vast. Standaard de ophaaltijd plus ruimte voor de portie die
 * nog loopt en de concepten. Loopt er al een ronde voor deze gebruiker, dan doet deze niets en zegt hij `bezig`.
 * `hersorteren`: zijn de vaste sorteerregels veranderd sinds de wachtende mail is gesorteerd, dan gaat die er opnieuw
 * langs zodra alle mail binnen is. Dat kost één keer extra tijd; daarna doet het niets meer tot de regels weer veranderen.
 */
export async function mailRonde(svc: SupabaseClient, gmail: Gmail, o: { userId: string; orgId: string; maxConcepten: number; maxMs?: number; slotMs?: number; hersorteren?: boolean }): Promise<RondeUitslag> {
    const start = Date.now();
    const maxMs = o.maxMs;
    return metSlot(maakSlot(svc, o.userId, o.orgId), o.slotMs ?? (maxMs ?? 30_000) + 150_000, async () => {
        const opslag = maakOpslag(svc, o.userId, o.orgId);
        const aiKies: AiKies = (feiten, tekst) => kiesMapMetAi({ orgId: o.orgId, feiten, tekst });
        const uitslag = await haalMailOp(gmail, opslag, { nu: new Date(), aiKies, tijdOp: maxMs ? () => Date.now() - start > maxMs : undefined });
        const rustig = o.hersorteren && uitslag.nogTeDoen === 0 ? await probeerHersorteren(() => hersorteer(gmail, opslag, aiKies)) : true;
        const max = rustig ? conceptenNu(uitslag, o.maxConcepten) : 0;
        const c = max > 0 ? await schrijfOntbrekendeConcepten(svc, gmail, { userId: o.userId, orgId: o.orgId, max }) : { geschreven: 0 };
        return { ...uitslag, concepten: c.geschreven };
    });
}

/** Samenvatting van de ochtendronde: één mislukte gebruiker stopt de rest niet. */
export function naCron(resultaten: ({ ok: true } | { ok: false; fout: string })[]): { gebruikers: number; gelukt: number; mislukt: number; fouten: string[] } {
    const fouten = [...new Set(resultaten.flatMap((r) => (r.ok === false ? [r.fout] : [])))];
    return { gebruikers: resultaten.length, gelukt: resultaten.filter((r) => r.ok).length, mislukt: resultaten.filter((r) => !r.ok).length, fouten };
}
