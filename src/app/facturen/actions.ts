/**
 * Server Actions voor facturen-CRUD + status-mutatie met inventory-cascade.
 *
 * Hard rule 5 (BBQ Architect): Zod-validatie + re-auth in elke action.
 * RLS doet tenant-isolatie via `organization_id` policies op `facturen`.
 *
 * Voorheen kon de Client direct een factuur op "verzonden" / "betaald"
 * markeren en daarmee `drainInventory()` triggeren — een gemanipuleerde
 * request kon dus zonder server-side checks de voorraad leegtrekken. Nu
 * loopt de status-cascade + voorraad-aftrek server-side via
 * `markFactuurStatus`.
 */

'use server';

import { z } from 'zod';
import { revalidatePath } from 'next/cache';
import { createServerSupabase } from '@/lib/supabase-server';
import { veiligBijwerken } from '@/lib/bewerken';
import { isDubbelNummer, prefixVan, vrijNummer, vrijOf } from '@/lib/vrijNummer';
import {
    FactuurSchema,
    FACTUUR_STATUSES,
} from '@/lib/schemas/factuur';

/* Geen `export type { FactuurInput }` — een 'use server' module mag alleen
   async functions exporteren, anders crasht de Turbopack server-actions-loader
   runtime. Importeer types direct uit @/lib/schemas/factuur. */

/* StatusMutationSchema blijft lokaal — het is een action-payload (niet de
   entity-shape) en hoort daarom niet in de centrale schemas-module. Hij
   gebruikt wel de geëxporteerde FACTUUR_STATUSES constant. */
const StatusMutationSchema = z.object({
    id: z.union([z.string().uuid(), z.coerce.number().int()]),
    new_status: z.enum(FACTUUR_STATUSES),
});

interface ActionResult<T = unknown> {
    data?: T;
    error?: string;
    fields?: Record<string, string[]>;
}

/* ─── upsertFactuur ─────────────────────────────────────────── */

/**
 * `basis` = de rij waarmee het formulier openging. Daarmee gaan alleen jouw wijzigingen naar de database en
 * springt een intussen betaalde factuur niet terug (lib/bewerken).
 * Een nieuwe factuur met een nummer dat al bestaat, krijgt het volgende vrije nummer; dat staat in `nummer`.
 */
export async function upsertFactuur(input: unknown, basis?: Record<string, unknown> | null): Promise<ActionResult<{ id: number | string; statusChanged: boolean; nummer?: string }>> {
    const parsed = FactuurSchema.safeParse(input);
    if (!parsed.success) {
        return {
            error: 'validation',
            fields: parsed.error.flatten().fieldErrors as Record<string, string[]>,
        };
    }

    const supabase = await createServerSupabase();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return { error: 'unauthorized' };

    const { id, ...rest } = parsed.data;

    /* RLS-fix 2026-06-12: WITH CHECK op `facturen` eist organization_id —
       zonder dit veld weigert de database elke nieuwe factuur stilletjes. */
    const { data: mem } = await supabase
        .from('organization_members')
        .select('organization_id')
        .eq('user_id', user.id)
        .eq('status', 'active')
        .limit(1)
        .maybeSingle();
    if (!mem?.organization_id) return { error: 'geen actieve organisatie gevonden' };

    if (id) {
        /* Detect of de status verandert — voor de UI om de inventory-cascade
           trigger te kunnen aanroepen na succes. */
        const { data: oldFactuur, error: leesFout } = await supabase
            .from('facturen').select('*').eq('id', id).maybeSingle();
        if (leesFout) return { error: leesFout.message };
        if (!oldFactuur) return { error: 'Deze factuur bestaat niet meer.' };
        const wilNummer = basis ? rest.nummer !== basis.nummer : rest.nummer !== oldFactuur.nummer;
        if (wilNummer) {
            const { data: bezet, error: nummerFout } = await supabase.from('facturen').select('id')
                .eq('organization_id', mem.organization_id).eq('nummer', rest.nummer).neq('id', id).limit(1);
            if (nummerFout) return { error: 'Het factuurnummer is nu niet te controleren. Er is niets opgeslagen.' };
            if ((bezet ?? []).length > 0) return { error: 'validation', fields: { nummer: ['Dit factuurnummer bestaat al.'] } };
        }

        /* Zonder basis (een oud scherm dat nog openstaat) geldt de rij van nu: dan is er niets te vergelijken. */
        const r = await veiligBijwerken(supabase, 'facturen', id, rest, basis ?? oldFactuur, ['status']);
        if (r.ok === false) return { error: r.error };

        const status = r.huidig.status as string;
        const statusChanged = oldFactuur.status !== status && (status === 'verzonden' || status === 'betaald');
        revalidatePath('/facturen');
        revalidatePath('/financien');
        return { data: { id, statusChanged } };
    }

    /* Het nummer op het scherm kan al vergeven zijn. Dan het volgende vrije, vers uit de database. */
    let nummer = rest.nummer;
    try {
        nummer = await vrijOf(supabase, 'facturen', mem.organization_id, nummer);
        for (let poging = 0; ; poging++) {
            const { data, error } = await supabase
                .from('facturen').insert({ ...rest, nummer, organization_id: mem.organization_id }).select('id').single();
            if (!error) {
                revalidatePath('/facturen');
                revalidatePath('/financien');
                return { data: { id: data.id, statusChanged: false, nummer } };
            }
            if (!isDubbelNummer(error) || poging >= 3) return { error: error.message };
            nummer = await vrijNummer(supabase, 'facturen', mem.organization_id, prefixVan(nummer));
        }
    } catch (e) {
        return { error: e instanceof Error ? e.message : 'De factuur is niet opgeslagen.' };
    }
}

/* ─── deleteFactuur ─────────────────────────────────────────── */

export async function deleteFactuur(id: number | string): Promise<ActionResult<{ ok: true }>> {
    const parsedId = z.union([z.string().uuid(), z.coerce.number().int()]).safeParse(id);
    if (!parsedId.success) return { error: 'validation' };

    const supabase = await createServerSupabase();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return { error: 'unauthorized' };

    /* Veilige delete-policy: alleen concept-facturen verwijderbaar.
       Betaalde / verzonden facturen moeten gecrediteerd worden, niet
       hard-deleted (BTW-audit trail). */
    const { data: factuur } = await supabase
        .from('facturen').select('status').eq('id', parsedId.data).maybeSingle();
    if (factuur && factuur.status && factuur.status !== 'concept' && factuur.status !== 'geannuleerd') {
        return { error: 'alleen concept- of geannuleerde facturen mogen worden verwijderd — credit de factuur i.p.v. te verwijderen' };
    }

    const { error } = await supabase.from('facturen').delete().eq('id', parsedId.data);
    if (error) {
        const msg = error.message.toLowerCase();
        if (msg.includes('foreign key') || msg.includes('violates')) {
            return { error: 'factuur heeft gekoppelde mutaties — eerst ontkoppelen' };
        }
        return { error: error.message };
    }
    revalidatePath('/facturen');
    revalidatePath('/financien');
    return { data: { ok: true } };
}

/* ─── markFactuurStatus (status-mutatie, server-side) ─────── */

/**
 * Verander factuur-status server-side (Zod + re-auth).
 *
 * Sinds de perfect-pass (2026-07-21) trekt dit GEEN voorraad meer af. Verbruik
 * is een keuken-/event-gebeurtenis (service-mise + event-afronden via
 * completeEventConsumption), niet iets dat bij het factureren van de klant
 * hoort. De oude drain matchte factuurregels via substring op willekeurige
 * inventory-rijen in de verkeerde eenheid en telde dubbel bovenop de event-
 * aftrek — een derde, ongecoördineerde schrijver op het getal waar de
 * bestellijst op leunt. Verwijderd.
 */
export async function markFactuurStatus(input: unknown): Promise<ActionResult<{ status: string }>> {
    const parsed = StatusMutationSchema.safeParse(input);
    if (!parsed.success) return { error: 'validation' };

    const supabase = await createServerSupabase();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return { error: 'unauthorized' };

    const { data: factuur, error: readErr } = await supabase
        .from('facturen').select('id, status').eq('id', parsed.data.id).single();
    if (readErr || !factuur) return { error: 'factuur niet gevonden' };

    const newStatus = parsed.data.new_status;
    if (factuur.status === newStatus) return { data: { status: newStatus } };

    const { error: updateErr } = await supabase
        .from('facturen').update({ status: newStatus }).eq('id', parsed.data.id);
    if (updateErr) return { error: updateErr.message };

    revalidatePath('/facturen');
    revalidatePath('/financien');
    return { data: { status: newStatus } };
}
