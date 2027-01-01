/**
 * Server Actions voor Verkoop → Toonbank (BA-9, BA-10).
 *
 * Huisregels: zod op alle invoer, re-auth binnen de action, de organisatie
 * uit organization_members. Afhandelen en goedkeuren mag alleen een Admin;
 * de databasefuncties controleren dat zelf ook (toonbank_journaal_afhandelen,
 * toonbank_dagstaat_goedkeuren).
 */

'use server';

import { z } from 'zod';
import { revalidatePath } from 'next/cache';
import { naToonbankBoekingen } from '@/lib/toonbank/naAfloop';
import { alleenNietBinnen, type MeldingRij } from '@/lib/toonbank/meldingen';
import { toonbankLid } from './_lib/lid';

type ActionResult<T = unknown> = { data: T } | { error: string };

async function alsAdmin() {
    const s = await toonbankLid();
    if (!s.user || !s.orgId || !s.isAdmin) return null;
    return s as typeof s & { orgId: string };
}

export interface AfhandelUitkomst {
    status: string;
    uitkomst: string;
}

/** Te controleren: een melding opnieuw verwerken, of met de hand afhandelen (met reden). */
export async function handelMeldingAf(input: unknown): Promise<ActionResult<AfhandelUitkomst>> {
    const parsed = z.object({
        journaalId: z.coerce.number().int().positive(),
        actie: z.enum(['opnieuw', 'opgelost']),
        reden: z.string().trim().max(500).nullable().default(null),
    }).safeParse(input);
    if (!parsed.success) return { error: 'validation' };
    if (parsed.data.actie === 'opgelost' && !parsed.data.reden) return { error: 'Geef een reden waarom dit is afgehandeld.' };
    const s = await alsAdmin();
    if (!s) return { error: 'Alleen een beheerder (Admin) handelt Toonbank-meldingen af.' };

    const { data, error } = await s.supabase.rpc('toonbank_journaal_afhandelen', {
        p_org: s.orgId, p_journaal_id: parsed.data.journaalId, p_actie: parsed.data.actie, p_reden: parsed.data.reden, p_door: s.user!.id,
    });
    if (error) return { error: error.code === '42501' ? 'Alleen een beheerder (Admin) handelt Toonbank-meldingen af.' : error.message };
    const r = (data ?? {}) as { status?: string; uitkomst?: string; product_ids?: string[]; melding?: string };
    if (r.uitkomst === 'kan_niet') return { error: r.melding ?? 'Deze melding kan BBQ Architect niet verwerken; handel hem met de hand af.' };
    naToonbankBoekingen(s.orgId, (r.product_ids ?? []).map(String));
    revalidatePath('/verkoop/toonbank', 'layout');
    return { data: { status: String(r.status ?? ''), uitkomst: String(r.uitkomst ?? '') } };
}

/**
 * Te controleren: gelijke meldingen samen afhandelen. De server kijkt zelf nog
 * eens of er op elke bon echt niets anders aan de hand is; de rest blijft staan.
 * Gaat het halverwege mis, dan komt terug hoeveel er al wél klaar zijn (`fout` zegt waarom).
 */
export async function handelBundelAf(input: unknown): Promise<ActionResult<{ afgehandeld: number; fout?: string }>> {
    const parsed = z.object({ ids: z.array(z.number().int().positive()).min(1).max(50), reden: z.string().trim().min(1, 'Geef een reden.').max(500) }).safeParse(input);
    if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'validation' };
    const s = await alsAdmin();
    if (!s) return { error: 'Alleen een beheerder (Admin) handelt Toonbank-meldingen af.' };
    const { data, error } = await s.supabase.from('toonbank_journaal').select('id, soort, verwerk_status, fout_code, ontvangen_at, gat_voor, resultaat')
        .eq('organization_id', s.orgId).in('id', parsed.data.ids);
    if (error) return { error: error.message };
    let afgehandeld = 0;
    for (const j of ((data ?? []) as unknown as MeldingRij[]).filter(alleenNietBinnen)) {
        const r = await s.supabase.rpc('toonbank_journaal_afhandelen', { p_org: s.orgId, p_journaal_id: j.id, p_actie: 'opgelost', p_reden: parsed.data.reden, p_door: s.user!.id });
        if (r.error) { revalidatePath('/verkoop/toonbank', 'layout'); return { data: { afgehandeld, fout: r.error.message } }; }
        if ((r.data as { status?: string } | null)?.status === 'opgelost') afgehandeld++;
    }
    revalidatePath('/verkoop/toonbank', 'layout');
    return { data: { afgehandeld } };
}

/** Dagstaten: een dagstaat met verschillen achteraf goedkeuren (met reden). */
export async function keurDagstaatGoed(input: unknown): Promise<ActionResult<{ status: string }>> {
    const parsed = z.object({ dagstaatId: z.string().uuid(), reden: z.string().trim().min(1, 'Geef een reden.').max(500) }).safeParse(input);
    if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'validation' };
    const s = await alsAdmin();
    if (!s) return { error: 'Alleen een beheerder (Admin) keurt een dagstaat goed.' };
    const { data, error } = await s.supabase.rpc('toonbank_dagstaat_goedkeuren', {
        p_org: s.orgId, p_dagstaat_id: parsed.data.dagstaatId, p_reden: parsed.data.reden, p_door: s.user!.id,
    });
    if (error) return { error: error.code === '42501' ? 'Alleen een beheerder (Admin) keurt een dagstaat goed.' : error.message };
    revalidatePath('/verkoop/toonbank', 'layout');
    return { data: { status: String((data as { status?: string } | null)?.status ?? 'goedgekeurd') } };
}

/**
 * Dagstaten: opnieuw narekenen uit de bonnen (bijvoorbeeld na het afhandelen van een bon).
 * Alleen een Admin (review M2 K5); toonbank_dagstaat_narekenen controleert dat ook en rekent
 * nooit als "aangevuld", zodat een goedgekeurde dagstaat goedgekeurd blijft.
 */
export async function rekenDagstaatNa(input: unknown): Promise<ActionResult<{ status: string; verschillen: number }>> {
    const parsed = z.object({ dagstaatId: z.string().uuid() }).safeParse(input);
    if (!parsed.success) return { error: 'validation' };
    const s = await alsAdmin();
    if (!s) return { error: 'Alleen een beheerder (Admin) rekent een dagstaat na.' };
    const { data, error } = await s.supabase.rpc('toonbank_dagstaat_narekenen', { p_org: s.orgId, p_dagstaat_id: parsed.data.dagstaatId });
    if (error) return { error: error.code === '42501' ? 'Alleen een beheerder (Admin) rekent een dagstaat na.' : error.message };
    const r = (data ?? {}) as { status?: string; verschillen?: unknown[] };
    revalidatePath('/verkoop/toonbank', 'layout');
    return { data: { status: String(r.status ?? ''), verschillen: (r.verschillen ?? []).length } };
}
