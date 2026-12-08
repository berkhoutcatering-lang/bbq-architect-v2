// Eén ophaalronde voor één gebruiker: nieuwe mail binnenhalen en concepten klaarzetten.
import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { schrijfOntbrekendeConcepten } from './concepten';
import type { Gmail } from './gmailApi';
import { haalMailOp, type OphaalUitslag } from './ophalen';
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

export type RondeUitslag = (OphaalUitslag & { concepten: number }) | { bezig: true };

/**
 * `maxMs`: zo lang mag het ophalen in deze aanroep duren. Is er dan nog mail over (de eerste keer, of na een week
 * zonder koppeling), dan zegt `nogTeDoen` hoeveel, en gaat de volgende aanroep verder waar deze ophield.
 * `slotMs`: zo lang houdt deze ronde het slot hooguit vast. Standaard de ophaaltijd plus ruimte voor de portie die
 * nog loopt en de concepten. Loopt er al een ronde voor deze gebruiker, dan doet deze niets en zegt hij `bezig`.
 */
export async function mailRonde(svc: SupabaseClient, gmail: Gmail, o: { userId: string; orgId: string; maxConcepten: number; maxMs?: number; slotMs?: number }): Promise<RondeUitslag> {
    const start = Date.now();
    const maxMs = o.maxMs;
    return metSlot(maakSlot(svc, o.userId, o.orgId), o.slotMs ?? (maxMs ?? 30_000) + 150_000, async () => {
        const uitslag = await haalMailOp(gmail, maakOpslag(svc, o.userId, o.orgId), {
            nu: new Date(),
            aiKies: (feiten, tekst) => kiesMapMetAi({ orgId: o.orgId, feiten, tekst }),
            tijdOp: maxMs ? () => Date.now() - start > maxMs : undefined,
        });
        const max = conceptenNu(uitslag, o.maxConcepten);
        const c = max > 0 ? await schrijfOntbrekendeConcepten(svc, gmail, { userId: o.userId, orgId: o.orgId, max }) : { geschreven: 0 };
        return { ...uitslag, concepten: c.geschreven };
    });
}

/** Samenvatting van de ochtendronde: één mislukte gebruiker stopt de rest niet. */
export function naCron(resultaten: ({ ok: true } | { ok: false; fout: string })[]): { gebruikers: number; gelukt: number; mislukt: number } {
    return { gebruikers: resultaten.length, gelukt: resultaten.filter((r) => r.ok).length, mislukt: resultaten.filter((r) => !r.ok).length };
}
