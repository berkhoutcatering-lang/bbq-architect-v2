/**
 * Content — opslaan. De enige plek waar Content schrijft: de tabel
 * kantoor_concepten en de privé-bucket kantoor-concepten. Raakt geen
 * winkel_producten, winkel_artikelen, site of Experience-app.
 *
 * Dezelfde levering nog eens opslaan werkt de concepten bij (geen dubbele).
 * Een concept dat jij al goedkeurde of afkeurde, blijft zoals het is.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Concept, LeveringUitslag } from './ketting';

export const BUCKET = 'kantoor-concepten';

export interface Opgeslagen { nieuw: number; bijgewerkt: number; vastgezet: number }

export async function bewaarLevering(
    sb: SupabaseClient,
    o: { organizationId: string; leveringSleutel: string; ketenId?: string | null },
    uitslag: LeveringUitslag,
): Promise<Opgeslagen> {
    const uit: Opgeslagen = { nieuw: 0, bijgewerkt: 0, vastgezet: 0 };
    const { data: al, error } = await sb
        .from('kantoor_concepten')
        .select('id, soort, product_sleutel, status, updated_at')
        .eq('organization_id', o.organizationId)
        .eq('levering_sleutel', o.leveringSleutel);
    if (error) throw new Error(`concepten lezen: ${error.message}`);
    const bestaand = new Map((al ?? []).map((r) => [`${r.soort}|${r.product_sleutel ?? ''}`, r as { id: string; status: string; updated_at: string }]));

    for (const c of uitslag.concepten) {
        const oud = bestaand.get(`${c.soort}|${c.product_sleutel ?? ''}`);
        if (oud && oud.status !== 'concept') { uit.vastgezet++; continue; }
        const bestand_pad = await uploadBestanden(sb, o, c);
        const rij = {
            organization_id: o.organizationId,
            keten_id: o.ketenId ?? null,
            levering_sleutel: o.leveringSleutel,
            soort: c.soort,
            product_sleutel: c.product_sleutel,
            titel: c.titel,
            status: 'concept' as const,
            inhoud: c.inhoud,
            bestand_pad,
            opmerkingen: c.opmerkingen,
            ai_model: c.ai?.model ?? null,
            ai_invoer_tokens: c.ai?.invoer ?? 0,
            ai_uitvoer_tokens: c.ai?.uitvoer ?? 0,
            updated_at: new Date().toISOString(),
        };
        /* Keurde jij het goed terwijl het bestand nog omhoog ging, dan blijft jouw keuze staan. */
        const r: { error: { message: string } | null; data?: unknown[] | null } = oud
            ? await sb.from('kantoor_concepten').update(rij).eq('id', oud.id).eq('status', 'concept').eq('updated_at', oud.updated_at).select('id')
            : await sb.from('kantoor_concepten').insert(rij);
        if (r.error) throw new Error(`${c.titel}: ${r.error.message}`);
        if (!oud) uit.nieuw++; else if (r.data?.length) uit.bijgewerkt++; else uit.vastgezet++;
    }
    return uit;
}

/** Uploadt de bestanden van een concept; geeft het pad van het eerste terug. */
async function uploadBestanden(sb: SupabaseClient, o: { organizationId: string; leveringSleutel: string }, c: Concept): Promise<string | null> {
    let eerste: string | null = null;
    for (const b of c.bestanden) {
        const pad = `${o.organizationId}/${o.leveringSleutel}/${b.naam}`;
        const { error } = await sb.storage.from(BUCKET).upload(pad, b.bytes, { contentType: b.mime, upsert: true });
        if (error) throw new Error(`${c.titel}: upload ${b.naam}: ${error.message}`);
        eerste ??= pad;
    }
    return eerste;
}
