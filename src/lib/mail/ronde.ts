// Eén ophaalronde voor één gebruiker: nieuwe mail binnenhalen en concepten klaarzetten.
import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { schrijfOntbrekendeConcepten } from './concepten';
import type { Gmail } from './gmailApi';
import { haalMailOp, type OphaalUitslag } from './ophalen';
import { maakOpslag } from './opslag';
import { kiesMapMetAi } from './sorteerAi';

export async function mailRonde(svc: SupabaseClient, gmail: Gmail, o: { userId: string; orgId: string; maxConcepten: number }): Promise<OphaalUitslag & { concepten: number }> {
    const uitslag = await haalMailOp(gmail, maakOpslag(svc, o.userId, o.orgId), {
        nu: new Date(),
        aiKies: (feiten, tekst) => kiesMapMetAi({ orgId: o.orgId, feiten, tekst }),
    });
    const c = o.maxConcepten > 0 ? await schrijfOntbrekendeConcepten(svc, gmail, { userId: o.userId, orgId: o.orgId, max: o.maxConcepten }) : { geschreven: 0 };
    return { ...uitslag, concepten: c.geschreven };
}

/** Samenvatting van de ochtendronde: één mislukte gebruiker stopt de rest niet. */
export function naCron(resultaten: ({ ok: true } | { ok: false; fout: string })[]): { gebruikers: number; gelukt: number; mislukt: number } {
    return { gebruikers: resultaten.length, gelukt: resultaten.filter((r) => r.ok).length, mislukt: resultaten.filter((r) => !r.ok).length };
}
