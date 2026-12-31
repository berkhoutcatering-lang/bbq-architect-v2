/**
 * Server Actions voor Instellingen → Toonbank (BA-7a).
 *
 * Huisregels:
 *  - Zod op alle invoer; re-auth BINNEN de action.
 *  - De organisatie komt uit organization_members, nooit uit de client.
 *  - Alleen een Admin beheert tablets, rollen en inlogcodes: dit is de
 *    toegang tot de kassa.
 *  - Koppelcode en inlogcode gaan alleen als scrypt-hash naar de database
 *    (deviceAuth.hashPin). De koppelcode komt één keer terug om te tonen; de
 *    inlogcode nooit.
 *  - Tablets maken, opnieuw koppelen en intrekken lopen via de
 *    databasefuncties (toonbank_apparaat_*, met private.vereis_org); rol en
 *    inlogcode via personeel, met RLS.
 */

'use server';

import { z } from 'zod';
import { revalidatePath } from 'next/cache';
import { createServerSupabase } from '@/lib/supabase-server';
import { hashPin } from '@/lib/prep/deviceAuth';
import { hashKoppelcode, maakKoppelcode } from '@/lib/toonbank/koppelcode';
import { zwakkeInlogcode, type NieuweKoppelcode } from '@/lib/toonbank/beheer';
import { MyposFout, myposConfig, remTot, type MyposTerminal } from '@/lib/toonbank/mypos';
import { standaardMypos } from '@/lib/toonbank/pinkoppeling';

type ActionResult<T = unknown> = { data: T } | { error: string };

const PAD = '/instellingen/toonbank';

async function alsAdmin() {
    const supabase = await createServerSupabase();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return null;
    const { data } = await supabase
        .from('organization_members')
        .select('organization_id, role')
        .eq('user_id', user.id)
        .eq('status', 'active')
        .limit(1)
        .maybeSingle();
    if (!data?.organization_id || data.role !== 'Admin') return null;
    return { supabase, user, orgId: data.organization_id as string };
}

function eersteFout(e: z.ZodError): string {
    return e.issues[0]?.message ?? 'Controleer de velden';
}

export async function tabletToevoegen(input: unknown): Promise<ActionResult<NieuweKoppelcode>> {
    const parsed = z.object({
        naam: z.string().trim().min(1, 'Geef de tablet een naam').max(60, 'Hooguit 60 tekens'),
        locatie: z.enum(['winkel', 'event']).default('winkel'),
    }).safeParse(input);
    if (!parsed.success) return { error: eersteFout(parsed.error) };
    const s = await alsAdmin();
    if (!s) return { error: 'Alleen een beheerder (Admin) kan tablets toevoegen.' };

    const koppelcode = maakKoppelcode();
    const { data, error } = await s.supabase.rpc('toonbank_apparaat_nieuw', {
        p_org: s.orgId, p_naam: parsed.data.naam, p_locatie: parsed.data.locatie, p_koppelcode_hash: await hashKoppelcode(koppelcode), p_door: s.user.id,
    });
    if (error || !data) return { error: error?.message ?? 'Tablet toevoegen mislukt' };
    const r = data as { apparaat_id: string; code: string; naam: string; koppelcode_geldig_tot: string };
    revalidatePath(PAD);
    return { data: { apparaat_id: r.apparaat_id, code: r.code, naam: r.naam, koppelcode, geldig_tot: r.koppelcode_geldig_tot } };
}

export async function nieuweKoppelcode(input: unknown): Promise<ActionResult<NieuweKoppelcode>> {
    const parsed = z.object({ apparaatId: z.string().uuid() }).safeParse(input);
    if (!parsed.success) return { error: 'validation' };
    const s = await alsAdmin();
    if (!s) return { error: 'Alleen een beheerder (Admin) kan tablets koppelen.' };

    const koppelcode = maakKoppelcode();
    const { data, error } = await s.supabase.rpc('toonbank_apparaat_koppelcode', {
        p_org: s.orgId, p_apparaat_id: parsed.data.apparaatId, p_koppelcode_hash: await hashKoppelcode(koppelcode),
    });
    if (error || !data) return { error: error?.code === 'P0002' ? 'Deze tablet bestaat niet of is ingetrokken.' : error?.message ?? 'Nieuwe code mislukt' };
    const r = data as { apparaat_id: string; code: string; naam: string; koppelcode_geldig_tot: string };
    revalidatePath(PAD);
    return { data: { apparaat_id: r.apparaat_id, code: r.code, naam: r.naam, koppelcode, geldig_tot: r.koppelcode_geldig_tot } };
}

export async function tabletIntrekken(input: unknown): Promise<ActionResult<{ uitkomst: string }>> {
    const parsed = z.object({
        apparaatId: z.string().uuid(),
        reden: z.string().trim().max(200).nullable().default(null),
    }).safeParse(input);
    if (!parsed.success) return { error: 'validation' };
    const s = await alsAdmin();
    if (!s) return { error: 'Alleen een beheerder (Admin) kan tablets intrekken.' };

    const { data, error } = await s.supabase.rpc('toonbank_apparaat_intrekken', {
        p_org: s.orgId, p_apparaat_id: parsed.data.apparaatId, p_reden: parsed.data.reden, p_door: s.user.id,
    });
    if (error) return { error: error.code === 'P0002' ? 'Deze tablet bestaat niet.' : error.message };
    revalidatePath(PAD);
    return { data: { uitkomst: String((data as { uitkomst?: string } | null)?.uitkomst ?? 'ingetrokken') } };
}

/**
 * Contract 1.3: de myPOS-terminal van een tablet (8 cijfers, zoals in de myPOS-account). Leeg = geen
 * koppeling; de Toonbank pint dan met de hand. De koppeling werkt pas als ook de myPOS-sleutels in
 * Vercel staan (MYPOS_EPOS_* in .env.example).
 */
export async function zetMyposTerminal(input: unknown): Promise<ActionResult<{ mypos_terminal_id: string | null }>> {
    const parsed = z.object({
        apparaatId: z.string().uuid(),
        terminalId: z.string().trim().regex(/^(\d{8})?$/, 'Een myPOS-terminal-ID is 8 cijfers (of leeg).'),
    }).safeParse(input);
    if (!parsed.success) return { error: eersteFout(parsed.error) };
    const s = await alsAdmin();
    if (!s) return { error: 'Alleen een beheerder (Admin) kan de myPOS koppelen.' };

    const { data, error } = await s.supabase.rpc('toonbank_apparaat_mypos', {
        p_org: s.orgId, p_apparaat_id: parsed.data.apparaatId, p_terminal_id: parsed.data.terminalId || null,
    });
    if (error) {
        if (error.code === '23505') return { error: 'Deze myPOS hoort al bij een andere tablet.' };
        if (error.code === 'P0002') return { error: 'Deze tablet bestaat niet of is ingetrokken.' };
        if (error.code === '42883') return { error: 'De database kent de koppeling nog niet (migratie 20261029100000).' };
        return { error: error.message };
    }
    revalidatePath(PAD);
    return { data: { mypos_terminal_id: (data as { mypos_terminal_id: string | null } | null)?.mypos_terminal_id ?? null } };
}

/**
 * De koppeling met myPOS één keer testen: kloppen de MYPOS_EPOS-sleutels, en welke terminals staan
 * er in de myPOS-account (met hun terminal-ID)? Eén poging: weigert myPOS de sleutels, dan staat de
 * rem erop (een uur), zodat het account niet op slot gaat na 3 foute pogingen.
 */
export async function testMyposKoppeling(): Promise<ActionResult<{ omgeving: 'demo' | 'live'; terminals: MyposTerminal[] }>> {
    const s = await alsAdmin();
    if (!s) return { error: 'Alleen een beheerder (Admin) kan de myPOS-koppeling testen.' };
    const cfg = myposConfig();
    if (!cfg) return { error: 'De MYPOS_EPOS-sleutels staan nog niet (allemaal) in Vercel. Zet ze erin en deploy opnieuw.' };
    if (cfg.organisatieId !== s.orgId) return { error: 'MYPOS_EPOS_ORGANISATIE_ID hoort niet bij deze organisatie.' };
    const rem = remTot(cfg);
    if (rem) return { error: `myPOS weigerde de sleutels net. Opnieuw proberen kan om ${new Date(rem).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Amsterdam' })}; kijk intussen de sleutels in Vercel na.` };
    const { client } = standaardMypos();
    if (!client) return { error: 'De koppeling met myPOS staat uit.' };
    try {
        const terminals = await client.terminals();
        return { data: { omgeving: cfg.basis.includes('demo') ? 'demo' : 'live', terminals } };
    } catch (e) {
        if (e instanceof MyposFout && e.status === 0) return { error: 'myPOS was niet bereikbaar. Probeer het zo opnieuw.' };
        if (e instanceof MyposFout && e.toestemming) return { error: `De sleutels kloppen, maar myPOS weigert de opdracht (${e.status}). Vraag myPOS of de koppeling "POS Payments" voor je winkel nog aanstaat.` };
        return { error: e instanceof Error ? e.message : 'De test met myPOS lukte niet.' };
    }
}

export async function zetToonbankRol(input: unknown): Promise<ActionResult<{ ok: true }>> {
    const parsed = z.object({
        personeelId: z.string().uuid(),
        rol: z.enum(['medewerker', 'eigenaar']).nullable(),
    }).safeParse(input);
    if (!parsed.success) return { error: 'validation' };
    const s = await alsAdmin();
    if (!s) return { error: 'Alleen een beheerder (Admin) kan rollen geven.' };

    const { data, error } = await s.supabase.from('personeel')
        .update({ toonbank_rol: parsed.data.rol })
        .eq('id', parsed.data.personeelId)
        .eq('organization_id', s.orgId)
        .select('id');
    if (error) return { error: error.message };
    if (!data?.length) return { error: 'Medewerker niet gevonden.' };
    revalidatePath(PAD);
    return { data: { ok: true } };
}

/**
 * De instellingen die de Toonbank via GET status krijgt (BA-7b): alcohol
 * toegestaan, contant aan en de contantgrens (nooit boven € 3.000).
 */
export async function zetToonbankInstellingen(input: unknown): Promise<ActionResult<{ ok: true }>> {
    const parsed = z.object({
        alcohol_toegestaan: z.boolean(),
        contant_aan: z.boolean(),
        contant_limiet_cents: z.number().int().min(1, 'De contantgrens is meer dan € 0').max(300_000, 'Contant kan nooit vanaf € 3.000 (wet sinds 1 januari 2026)'),
        /* Contract 1.4: echte stickers met een prijs uit het gewicht (migratie 20261103120000). */
        gewicht_toegestaan: z.boolean().optional(),
        /* Stap K1: de kassa schrijft mee (migratie 20270106090000). */
        meten_aan: z.boolean().optional(),
    }).safeParse(input);
    if (!parsed.success) return { error: eersteFout(parsed.error) };
    const s = await alsAdmin();
    if (!s) return { error: 'Alleen een beheerder (Admin) kan dit wijzigen.' };

    const { data, error } = await s.supabase.from('winkel_instellingen')
        .update({
            toonbank_alcohol_toegestaan: parsed.data.alcohol_toegestaan,
            toonbank_contant_aan: parsed.data.contant_aan,
            toonbank_contant_limiet_cents: parsed.data.contant_limiet_cents,
            ...(parsed.data.gewicht_toegestaan === undefined ? {} : { toonbank_gewicht_toegestaan: parsed.data.gewicht_toegestaan }),
            ...(parsed.data.meten_aan === undefined ? {} : { toonbank_meten_aan: parsed.data.meten_aan }),
        })
        .eq('organization_id', s.orgId)
        .select('organization_id');
    if (error) return { error: error.message };
    if (!data?.length) return { error: 'Er zijn nog geen winkelinstellingen; zet eerst de webshop op.' };
    revalidatePath(PAD);
    return { data: { ok: true } };
}

/**
 * De inlogcode zetten (4 tot 6 cijfers). Dit is dezelfde code als op de
 * keuken-tablet (personeel.kds_pin_hash): één code per persoon. Een nieuwe
 * code heft een blokkade op.
 */
export async function zetInlogcode(input: unknown): Promise<ActionResult<{ ok: true }>> {
    const parsed = z.object({
        personeelId: z.string().uuid(),
        inlogcode: z.string().regex(/^\d{4,6}$/, 'Een inlogcode is 4 tot 6 cijfers'),
    }).safeParse(input);
    if (!parsed.success) return { error: eersteFout(parsed.error) };
    const s = await alsAdmin();
    if (!s) return { error: 'Alleen een beheerder (Admin) kan inlogcodes zetten.' };
    if (zwakkeInlogcode(parsed.data.inlogcode)) {
        return { error: 'Kies een code die niet zo makkelijk te raden is (geen 1111 of 1234).' };
    }

    const { data, error } = await s.supabase.from('personeel')
        .update({ kds_pin_hash: await hashPin(parsed.data.inlogcode), kds_pin_lockout_until: null })
        .eq('id', parsed.data.personeelId)
        .eq('organization_id', s.orgId)
        .select('id');
    if (error) return { error: error.message };
    if (!data?.length) return { error: 'Medewerker niet gevonden.' };
    revalidatePath(PAD);
    return { data: { ok: true } };
}
