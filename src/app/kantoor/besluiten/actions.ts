/**
 * Tikken op de besluitenlijst. Alleen de eigenaar, en elk antwoord gaat met zijn
 * eigen login naar de database; die controleert het nog een keer. Hier wordt
 * nooit voorraad geboekt.
 */

'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { bewaarNummers, leesNummers } from '@/app/leveranciers/nummers';
import { allesZoalsGetoond, kiesBesluit, maakTaken } from '@/lib/kantoor/dossier/opslag';
import type { KetenRij } from '@/lib/kantoor/dossier/kaart';
import { createServerSupabase, createServiceSupabase } from '@/lib/supabase-server';

export type Uit = { ok: string } | { fout: string };

const ONGELDIG = { fout: 'Dit klopt niet. Ververs de lijst.' };
const VERANDERD = 'Dit is intussen veranderd. Ververs de lijst.';
/** Fouten uit de database, in gewone taal. De rest komt in het logboek. */
const TEKST: Record<string, string> = {
    WV024: 'Precies deze factuur staat er al. Dit kan geen andere factuur zijn.',
    P0002: 'Dit kan hier nog niet: de andere levering heeft geen dossier. Er is niets veranderd.',
    22023: VERANDERD,
    42501: 'Alleen de eigenaar kan dit beslissen.',
};

async function eigenaar() {
    const sb = await createServerSupabase();
    const { data: { user } } = await sb.auth.getUser();
    if (!user) return null;
    const { data } = await sb.from('organization_members').select('organization_id, role').eq('user_id', user.id).eq('status', 'active').order('created_at').limit(1).maybeSingle();
    return data?.role === 'Admin' ? { sb, orgId: data.organization_id as string } : null;
}
type Eigenaar = NonNullable<Awaited<ReturnType<typeof eigenaar>>>;

async function tik<T>(vorm: z.ZodType<T>, invoer: unknown, doe: (s: Eigenaar, v: T) => Promise<Uit>): Promise<Uit> {
    const p = vorm.safeParse(invoer);
    if (!p.success) return ONGELDIG;
    const s = await eigenaar();
    if (!s) return { fout: TEKST[42501] };
    try {
        return await doe(s, p.data);
    } catch (e) {
        const code = (e as { code?: string | null }).code ?? '';
        if (!TEKST[code]) console.error('[besluiten]', e instanceof Error ? e.message : e);
        return { fout: TEKST[code] ?? 'Het is niet gelukt. Ververs de lijst en kijk of het toch gedaan is.' };
    } finally {
        revalidatePath('/kantoor/besluiten');
    }
}

async function roep<T>(s: Eigenaar, functie: string, invoer: Record<string, unknown>): Promise<T> {
    const { data, error } = await s.sb.rpc(functie, { p_org: s.orgId, ...invoer });
    if (error) throw error;
    return data as T;
}

/** Een open dossier krijgt zijn taken. Mislukt dat, dan blijft het antwoord van Mathijs gewoon staan. */
async function naOpen(orgId: string, dossierId: string): Promise<void> {
    try { await maakTaken(createServiceSupabase(), orgId, dossierId); } catch (e) { console.error('[besluiten] taken', e instanceof Error ? e.message : e); }
}

export async function kiesLeverancier(invoer: unknown): Promise<Uit> {
    return tik(z.object({ dossierId: z.uuid(), leverancierId: z.number().int().positive() }), invoer, async (s, v) => {
        const r = await roep<{ ok: boolean; botst_met?: string; vraag?: string }>(s, 'kantoor_dossier_leverancier', { p_dossier_id: v.dossierId, p_leverancier_id: v.leverancierId });
        if (r.botst_met) return { fout: 'Deze factuur van deze leverancier staat er al. Er is niets dubbel gemaakt.' };
        if (r.vraag) return { ok: 'Leverancier bewaard. Er is nog één vraag.' };
        await naOpen(s.orgId, v.dossierId);
        return { ok: 'Leverancier bewaard.' };
    });
}

/** van: wat er op het scherm stond. Leeg = de vraag is vervallen. */
export async function isAndere(invoer: unknown): Promise<Uit> {
    return tik(z.object({ dossierId: z.uuid(), van: z.array(z.uuid()).max(50) }), invoer, async (s, v) => {
        const r = await roep<{ ok: boolean }>(s, 'kantoor_dossier_los', { p_dossier: v.dossierId, p_van: v.van });
        if (!r.ok) return { ok: 'Bewaard. Er is nog een vraag.' };
        await naOpen(s.orgId, v.dossierId);
        return { ok: 'Bewaard als een aparte levering.' };
    });
}

export async function hoortBij(invoer: unknown): Promise<Uit> {
    return tik(z.object({ dossierId: z.uuid(), levering: z.uuid() }), invoer, async (s, v) => {
        await roep(s, 'kantoor_dossier_koppel', { p_factuur: v.dossierId, p_levering: v.levering });
        return { ok: 'Factuur aan de levering gekoppeld. De voorraad verandert niet.' };
    });
}

/** Vult alleen lege vakjes bij de leverancier van dit dossier. Wat er al staat, blijft staan. */
export async function bewaarFactuurnummers(invoer: unknown): Promise<Uit> {
    return tik(z.object({ ketenId: z.uuid() }), invoer, async (s, v) => {
        const sb = createServiceSupabase();
        const { data: k, error } = await sb.from('kantoor_ketens').select('plan').eq('id', v.ketenId).eq('organization_id', s.orgId).eq('soort', 'levering').maybeSingle();
        if (error) throw error;
        const plan = k?.plan as KetenRij['plan'] | undefined;
        const { data: d, error: e2 } = await sb.from('kantoor_dossiers').select('leverancier_id').eq('id', plan?.dossier_id ?? v.ketenId).eq('organization_id', s.orgId).maybeSingle();
        if (e2) throw e2;
        const kop = plan?.lezing?.kop;
        if (!kop || !d?.leverancier_id) return { fout: VERANDERD };
        const nu = await leesNummers(d.leverancier_id as number);
        if ('error' in nu) return { fout: nu.error };
        const r = await bewaarNummers({
            id: d.leverancier_id, kvk: nu.data.kvk || (kop.kvk ?? ''), btw: nu.data.btw || (kop.btwNummer ?? ''), iban: nu.data.iban || (kop.iban ?? ''),
        });
        if ('data' in r) return { ok: 'Nummers bewaard bij de leverancier.' };
        if ('error' in r) return { fout: r.error };
        if ('fouten' in r) return { fout: Object.values(r.fouten).join(' ') };
        return { fout: VERANDERD };
    });
}

const Besluit = z.object({ id: z.uuid(), versie: z.number().int().positive() });
const TIK: Record<string, string> = { veranderd: 'Het voorstel is intussen veranderd. Ververs de lijst.', al_beslist: 'Dit is al beslist.', reden_nodig: 'Schrijf er kort bij waarom.' };

export async function beslis(invoer: unknown): Promise<Uit> {
    return tik(Besluit.extend({ keuze: z.enum(['goedkeuren', 'terugsturen', 'afwijzen']), reden: z.string().trim().max(500).optional() }), invoer, async (s, v) => {
        const r = await kiesBesluit(s.sb, s.orgId, v.id, v.versie, v.keuze, v.reden || undefined);
        if (r.ok === false) return { fout: TIK[r.reden] };
        return { ok: { goedkeuren: 'Goedgekeurd.', terugsturen: 'Teruggestuurd.', afwijzen: 'Afgewezen.' }[v.keuze] };
    });
}

export async function allesGoed(invoer: unknown): Promise<Uit> {
    return tik(z.array(Besluit).min(1).max(50), invoer, async (s, v) => {
        const r = await allesZoalsGetoond(s.sb, s.orgId, v.map((b) => ({ besluitId: b.id, versie: b.versie })));
        const n = r.tegengehouden.length;
        return n ? { fout: `${r.akkoord.length} goedgekeurd, ${n} niet: die ${n === 1 ? 'is' : 'zijn'} intussen veranderd.` } : { ok: `${r.akkoord.length} goedgekeurd.` };
    });
}
