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
import { zetTellingKlaar } from '@/lib/kantoor/dossier/telling';
import type { KetenRij } from '@/lib/kantoor/dossier/kaart';
import type { Lezing } from '@/lib/kantoor/dossier/lees';
import { MAX_VRAGEN, vulIn } from '@/lib/kantoor/dossier/navraag';
import { leesLeveranciers, nieuweNummers } from './laad';
import { createServerSupabase, createServiceSupabase } from '@/lib/supabase-server';

export type Uit = { ok: string } | { fout: string } | { /** Eerst antwoord van Mathijs nodig. */ vraag: string; ketenId: string; invoerId: string };

const ONGELDIG = { fout: 'Dit klopt niet. Ververs de lijst.' };
const VERANDERD = 'Dit is intussen veranderd. Ververs de lijst.';
/** Fouten uit de database, in gewone taal. De rest komt in het logboek. */
const TEKST: Record<string, string> = {
    WV024: 'Precies deze factuur staat er al. Dit kan geen andere factuur zijn.',
    P0002: VERANDERD,
    22023: VERANDERD,
    42501: 'Alleen de eigenaar kan dit beslissen.',
};

async function eigenaar() {
    const sb = await createServerSupabase();
    const { data: { user } } = await sb.auth.getUser();
    if (!user) return null;
    const { data } = await sb.from('organization_members').select('organization_id, role').eq('user_id', user.id).eq('status', 'active').order('created_at').limit(1).maybeSingle();
    return data?.role === 'Admin' ? { sb, orgId: data.organization_id as string, wie: user.id } : null;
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

/** Een open dossier krijgt zijn taken. Mislukt dat, dan blijft het antwoord van Mathijs gewoon staan. Onwaar: het dossier is nog niet open. */
async function naOpen(orgId: string, dossierId: string): Promise<boolean> {
    try {
        const sb = createServiceSupabase();
        const { data, error } = await sb.from('kantoor_dossiers').select('status, soort').eq('id', dossierId).eq('organization_id', orgId).maybeSingle();
        if (error) throw error;
        if (data?.status !== 'open') return false;
        /* Een creditnota wordt niet uitgepakt: net als bij plaatsPost geen taken. */
        if (data.soort === 'inkoopfactuur') await maakTaken(sb, orgId, dossierId);
    } catch (e) { console.error('[besluiten] taken', e instanceof Error ? e.message : (e as { message?: string }).message); }
    return true;
}

export async function kiesLeverancier(invoer: unknown): Promise<Uit> {
    return tik(z.object({ dossierId: z.uuid(), leverancierId: z.number().int().positive() }), invoer, async (s, v) => {
        const r = await roep<{ ok: boolean; botst_met?: string; vraag?: string }>(s, 'kantoor_dossier_leverancier', { p_dossier_id: v.dossierId, p_leverancier_id: v.leverancierId });
        if (r.botst_met) return { fout: 'Deze factuur van deze leverancier staat er al. Er is niets dubbel gemaakt.' };
        if (r.vraag) return { ok: 'Leverancier bewaard. Er is nog één vraag.' };
        return { ok: (await naOpen(s.orgId, v.dossierId)) ? 'Leverancier bewaard.' : 'Leverancier bewaard. Zonder factuurnummer gaat deze factuur nog niet verder.' };
    });
}

/** van: wat er op het scherm stond. Leeg = de vraag is vervallen. */
export async function isAndere(invoer: unknown): Promise<Uit> {
    return tik(z.object({ dossierId: z.uuid(), van: z.array(z.uuid()).max(50) }), invoer, async (s, v) => {
        const r = await roep<{ ok: boolean }>(s, 'kantoor_dossier_los', { p_dossier: v.dossierId, p_van: v.van });
        if (!r.ok) return { ok: 'Bewaard. Er is nog een vraag.' };
        return { ok: (await naOpen(s.orgId, v.dossierId)) ? 'Bewaard als een aparte levering.' : 'Bewaard. Zonder factuurnummer gaat deze factuur nog niet verder.' };
    });
}

export async function hoortBij(invoer: unknown): Promise<Uit> {
    return tik(z.object({ dossierId: z.uuid(), levering: z.uuid() }), invoer, async (s, v) => {
        /* Lijkt hij op een factuur die zelf al aan een levering hangt, dan hoort hij bij diezelfde levering. */
        const { data, error } = await createServiceSupabase().from('kantoor_dossiers').select('id, hoort_bij').eq('id', v.levering).eq('organization_id', s.orgId).maybeSingle();
        if (error) throw error;
        if (!data) return { fout: 'Dit kan hier nog niet: die levering is buiten het kantoor om geboekt. Er is niets veranderd.' };
        await roep(s, 'kantoor_dossier_koppel', { p_factuur: v.dossierId, p_levering: data.hoort_bij ?? v.levering });
        await naOpen(s.orgId, v.dossierId);
        return { ok: 'Factuur aan de levering gekoppeld. De voorraad verandert niet.' };
    });
}

/** Dezelfde factuur kwam nog een keer binnen. Het stuk blijft bewaard, er komt geen tweede dossier uit. */
export async function isDubbel(invoer: unknown): Promise<Uit> {
    return tik(z.object({ ketenId: z.uuid() }), invoer, async (s, v) => {
        const sb = createServiceSupabase();
        const { data: k, error } = await sb.from('kantoor_ketens').select('plan').eq('id', v.ketenId).eq('organization_id', s.orgId).eq('soort', 'levering').maybeSingle();
        if (error) throw error;
        const plan = k?.plan as KetenRij['plan'] | undefined;
        const { data: d, error: e2 } = await sb.from('kantoor_dossiers').select('status, vraag').eq('id', plan?.dossier_id ?? v.ketenId).eq('organization_id', s.orgId).maybeSingle();
        if (e2) throw e2;
        if (d?.status !== 'wacht_op_leverancier' || !d.vraag) return { fout: VERANDERD };
        const { error: e3 } = await sb.from('kantoor_ketens').update({ plan: { ...plan, dubbel: { door: s.wie, op: new Date().toISOString() } } }).eq('id', v.ketenId).eq('organization_id', s.orgId);
        if (e3) throw e3;
        return { ok: 'Klaar. Deze telt niet dubbel mee.' };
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
        const { alle, eigen } = await leesLeveranciers(sb, s.orgId);
        const l = alle.find((x) => x.id === d.leverancier_id);
        const nieuw = l && nieuweNummers({ kvk: kop.kvk ?? null, btw: kop.btwNummer ?? null, iban: kop.iban ?? null }, l, alle, eigen);
        if (!nieuw) return { fout: VERANDERD };
        const nu = await leesNummers(d.leverancier_id as number);
        if ('error' in nu) return { fout: nu.error };
        const r = await bewaarNummers({
            id: d.leverancier_id, kvk: nu.data.kvk || (nieuw.kvk ?? ''), btw: nu.data.btw || (nieuw.btw ?? ''), iban: nu.data.iban || (nieuw.iban ?? ''),
        });
        if ('data' in r) return { ok: 'Nummers bewaard bij de leverancier.' };
        if ('error' in r) return { fout: r.error };
        if ('fouten' in r) return { fout: Object.values(r.fouten).join(' ') };
        return { fout: VERANDERD };
    });
}

/** Mathijs leest een ontbrekend gegeven van het papier. De factuur wordt opnieuw nagerekend; het oude blijft in het plan staan. */
export async function vulFactuurIn(invoer: unknown): Promise<Uit> {
    const vorm = z.object({ ketenId: z.uuid(), antwoorden: z.array(z.object({ veld: z.string().max(40), waarde: z.string().max(40) })).min(1).max(MAX_VRAGEN) });
    return tik(vorm, invoer, async (s, v) => {
        const sb = createServiceSupabase();
        const { data: k, error } = await sb.from('kantoor_ketens').select('plan, updated_at').eq('id', v.ketenId).eq('organization_id', s.orgId).eq('soort', 'levering').maybeSingle();
        if (error) throw error;
        const plan = k?.plan as KetenRij['plan'] | undefined;
        if (!k || !plan?.lezing || plan.stap !== 'geplaatst' || plan.dubbel || plan.natelling?.sluit !== false) return { fout: VERANDERD };
        const r = vulIn(plan.lezing as Lezing, v.antwoorden, s.wie);
        if ('fout' in r) return r;
        const op = new Date().toISOString();
        const nieuw = { ...plan, lezing: r.lezing, natelling: r.natelling, verbeterd: [...(plan.verbeterd ?? []), ...r.correcties.map((c) => ({ ...c, op }))] };
        /* Alleen als er intussen niets aan veranderd is. */
        const { data: mijn, error: e2 } = await sb.from('kantoor_ketens').update({ plan: nieuw, updated_at: op }).eq('id', v.ketenId).eq('organization_id', s.orgId).eq('updated_at', k.updated_at).select('id');
        if (e2) throw e2;
        if (!mijn?.length) return { fout: VERANDERD };
        return { ok: r.natelling.sluit ? 'Bewaard. De factuur telt nu op.' : 'Bewaard. De factuur telt nog niet op. Kijk bij de punten.' };
    });
}

/** Van gelezen factuur naar het uitpakscherm. De voorraad verandert niet. */
export async function zetKlaar(invoer: unknown): Promise<Uit> {
    return tik(z.object({ ketenId: z.uuid(), tochApart: z.boolean().optional() }), invoer, async (s, v) => {
        const r = await zetTellingKlaar(createServiceSupabase(), s.orgId, v.ketenId, v.tochApart);
        if ('misschienDezelfde' in r) return { ...r.misschienDezelfde, ketenId: v.ketenId };
        revalidatePath('/m/uitpakken');
        return 'reden' in r ? { fout: r.reden } : { ok: r.nieuw ? 'Staat klaar bij Uitpakken.' : 'Stond al klaar bij Uitpakken.' };
    });
}

/** Dezelfde levering, al met de hand ingevoerd. De factuur komt niet nog eens op het uitpakscherm. */
export async function wasAlIngevoerd(invoer: unknown): Promise<Uit> {
    return tik(z.object({ ketenId: z.uuid(), invoerId: z.uuid() }), invoer, async (s, v) => {
        const sb = createServiceSupabase();
        const { data: k, error } = await sb.from('kantoor_ketens').select('plan, updated_at').eq('id', v.ketenId).eq('organization_id', s.orgId).eq('soort', 'levering').maybeSingle();
        if (error) throw error;
        const plan = k?.plan as KetenRij['plan'] | undefined;
        const { data: i, error: e2 } = await sb.from('voorraad_invoer').select('id').eq('id', v.invoerId).eq('organization_id', s.orgId).is('dossier_id', null).maybeSingle();
        if (e2) throw e2;
        /* Staat hij intussen toch klaar om te tellen, dan niet stil verbergen. */
        const { data: al, error: e3 } = await sb.from('voorraad_invoer').select('id').eq('organization_id', s.orgId).eq('dossier_id', plan?.dossier_id ?? v.ketenId).limit(1).maybeSingle();
        if (e3) throw e3;
        if (!k || !i || al || plan?.stap !== 'geplaatst') return { fout: VERANDERD };
        const op = new Date().toISOString();
        const { data: mijn, error: e4 } = await sb.from('kantoor_ketens').update({ plan: { ...plan, al_ingevoerd: { door: s.wie, op, invoer_id: v.invoerId } }, updated_at: op }).eq('id', v.ketenId).eq('organization_id', s.orgId).eq('updated_at', k.updated_at).select('id');
        if (e4) throw e4;
        return mijn?.length ? { ok: 'Bewaard. Deze levering telt niet dubbel.' } : { fout: VERANDERD };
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
