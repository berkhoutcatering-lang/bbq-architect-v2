/**
 * Uitpakscherm — server actions (agentenkantoor, inkoop en ontvangst).
 *
 * Scannen en aftikken schrijven alleen naar de regels van het concept.
 * De voorraad gaat pas omhoog bij "Klaar": kantoor_ontvangst_klaar, één
 * transactie, en alleen als het kantoor op echt staat (uitpakStand).
 * Barcodes komen alleen uit de scan van Mathijs.
 */

'use server';

import { dbBoek } from '@/lib/kantoor/hotel/opdrachten';
import { laadModi, standVan, uitpakStand } from '@/lib/kantoor/schaduw';
import { ontvangstkeurder, type OntvangstRegel } from '@/lib/kantoor/hotel/reviewers';
import { z } from 'zod';
import { revalidatePath } from 'next/cache';
import { createServerSupabase, createServiceSupabase } from '@/lib/supabase-server';
import { aftikken } from '@/lib/kantoor/ontvangst/aftik';
import { magKoppelen, verwerkScan, type BekendProduct, type ScanRegel, type ScanUitslag } from '@/lib/kantoor/ontvangst/scan';

type Uit<T = unknown> = { data: T } | { error: string };

async function sessie() {
    const supabase = await createServerSupabase();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return null;
    const { data } = await supabase.from('organization_members').select('organization_id')
        .eq('user_id', user.id).eq('status', 'active').limit(1).maybeSingle();
    if (!data?.organization_id) return null;
    return { supabase, user, orgId: data.organization_id as string };
}
type Sessie = NonNullable<Awaited<ReturnType<typeof sessie>>>;

/** De regels van een open levering uit het kantoor, met de barcode van het product. */
async function laadScanRegels(s: Sessie, invoerId: string): Promise<{ regels: ScanRegel[]; producten: BekendProduct[] } | { error: string }> {
    const { data: kop } = await s.supabase.from('voorraad_invoer').select('id, status, ketting_id')
        .eq('id', invoerId).eq('organization_id', s.orgId).maybeSingle();
    if (!kop || !kop.ketting_id) return { error: 'Deze levering is niet gevonden.' };
    if (kop.status !== 'concept') return { error: 'Deze levering is al geboekt.' };
    const { data: rijen, error } = await s.supabase.from('voorraad_invoer_regels')
        .select('id, bron_naam, concept, winkel_product_id, ean, overslaan, winkel_producten(ean)')
        .eq('invoer_id', invoerId).eq('overslaan', false);
    if (error) return { error: error.message };
    const regels: ScanRegel[] = (rijen ?? []).map((r) => {
        const c = (r.concept ?? {}) as { naam?: string };
        const p = r.winkel_producten as unknown as { ean: string | null } | null;
        return { id: r.id as string, naam: c.naam ?? (r.bron_naam as string), productId: (r.winkel_product_id as string | null) ?? null, productEan: p?.ean ?? null, ean: (r.ean as string | null) ?? null };
    });
    return { regels, producten: [] };
}

/** Alleen de producten met precies deze barcode: genoeg om dubbel en "niet op de lijst" te zien. */
async function productenMetCode(s: Sessie, code: string): Promise<BekendProduct[]> {
    const { data } = await s.supabase.from('winkel_producten').select('id, naam, ean').eq('organization_id', s.orgId).eq('ean', code).limit(5);
    return (data ?? []) as BekendProduct[];
}

const Id = z.string().uuid();

export async function scan(input: unknown): Promise<Uit<ScanUitslag>> {
    const p = z.object({ invoerId: Id, code: z.string().trim().min(1).max(40) }).safeParse(input);
    if (!p.success) return { error: 'Geen geldige scan.' };
    const s = await sessie();
    if (!s) return { error: 'Log opnieuw in.' };
    const l = await laadScanRegels(s, p.data.invoerId);
    if ('error' in l) return l;
    const code = p.data.code.replace(/\s+/g, '');
    return { data: verwerkScan(code, l.regels, await productenMetCode(s, code)) };
}

export async function koppel(input: unknown): Promise<Uit<{ regelId: string; code: string }>> {
    const p = z.object({ invoerId: Id, regelId: Id, code: z.string().trim().min(1).max(40) }).safeParse(input);
    if (!p.success) return { error: 'Geen geldige koppeling.' };
    const s = await sessie();
    if (!s) return { error: 'Log opnieuw in.' };
    const l = await laadScanRegels(s, p.data.invoerId);
    if ('error' in l) return l;
    const code = p.data.code.replace(/\s+/g, '');
    const mag = magKoppelen(code, p.data.regelId, l.regels, await productenMetCode(s, code));
    if ('melding' in mag) return { error: mag.melding };
    const { error } = await s.supabase.from('voorraad_invoer_regels').update({ ean: mag.code, ean_gescand: true })
        .eq('id', p.data.regelId).eq('invoer_id', p.data.invoerId);
    if (error) return { error: error.message };
    revalidatePath(`/m/uitpakken/${p.data.invoerId}`);
    return { data: { regelId: p.data.regelId, code: mag.code } };
}

export async function tikAf(input: unknown): Promise<Uit<{ regelId: string }>> {
    const p = z.object({
        invoerId: Id, regelId: Id,
        ontvangen: z.number().int().min(0).max(10000),
        kapot: z.boolean().optional(),
        notitie: z.string().max(500).nullable().optional(),
    }).safeParse(input);
    if (!p.success) return { error: 'Vul een heel aantal in.' };
    const s = await sessie();
    if (!s) return { error: 'Log opnieuw in.' };
    const { data: regel } = await s.supabase.from('voorraad_invoer_regels').select('id, gefactureerd_aantal, voorraad_invoer!inner(status, ketting_id, organization_id)')
        .eq('id', p.data.regelId).eq('invoer_id', p.data.invoerId).maybeSingle();
    const kop = regel?.voorraad_invoer as unknown as { status: string; ketting_id: string | null; organization_id: string } | undefined;
    if (!regel || !kop?.ketting_id || kop.organization_id !== s.orgId) return { error: 'Deze regel is niet gevonden.' };
    if (kop.status !== 'concept') return { error: 'Deze levering is al geboekt.' };
    const a = aftikken(regel.gefactureerd_aantal === null ? null : Number(regel.gefactureerd_aantal), p.data);
    if ('melding' in a) return { error: a.melding };
    const { error } = await s.supabase.from('voorraad_invoer_regels').update({
        ontvangen_aantal: a.aftik.ontvangen, afwijking: a.aftik.afwijking, afwijking_notitie: a.aftik.notitie,
        afgetikt_at: new Date().toISOString(), afgetikt_door: s.user.id,
    }).eq('id', p.data.regelId);
    if (error) return { error: error.message };
    revalidatePath(`/m/uitpakken/${p.data.invoerId}`);
    return { data: { regelId: p.data.regelId } };
}

/** Zet een regel terug op open (verkeerd afgetikt). */
export async function tikTerug(input: unknown): Promise<Uit<{ regelId: string }>> {
    const p = z.object({ invoerId: Id, regelId: Id }).safeParse(input);
    if (!p.success) return { error: 'validation' };
    const s = await sessie();
    if (!s) return { error: 'Log opnieuw in.' };
    const { error } = await s.supabase.from('voorraad_invoer_regels').update({
        ontvangen_aantal: null, afwijking: null, afwijking_notitie: null, afgetikt_at: null, afgetikt_door: null,
    }).eq('id', p.data.regelId).eq('invoer_id', p.data.invoerId).eq('organization_id', s.orgId);
    if (error) return { error: error.message };
    revalidatePath(`/m/uitpakken/${p.data.invoerId}`);
    return { data: { regelId: p.data.regelId } };
}

const SCHADUW = 'Het kantoor kijkt nu alleen mee. Je telling is bewaard, de voorraad is niet veranderd.';
const ONLEESBAAR = 'Ik kan nu niet zien of dit op echt staat. Er is niets geboekt. Probeer het zo nog eens.';

const FOUT: Record<string, string> = {
    WV033: SCHADUW,
    WV008: 'Deze levering is al geboekt.',
    WV010: 'Nog niet alles is afgetikt.',
};

export async function klaar(input: unknown): Promise<Uit<{ nieuweProducten: number; barcodes: number }>> {
    const p = z.object({ invoerId: Id }).safeParse(input);
    if (!p.success) return { error: 'validation' };
    const s = await sessie();
    if (!s) return { error: 'Log opnieuw in.' };
    const waarom = await boekenMagNiet(s, p.data.invoerId);
    if (waarom) return { error: waarom };
    const { data, error } = await s.supabase.rpc('kantoor_ontvangst_klaar', { p_org: s.orgId, p_invoer_id: p.data.invoerId });
    if (error) return { error: error.code === 'WV011' || error.code === 'WV009' ? error.message : FOUT[error.code ?? ''] ?? error.message };
    const d = (data ?? {}) as { nieuwe_producten?: number; barcodes?: number };
    await boekOntvangst(s, p.data.invoerId).catch(() => { /* het bord mag nooit iets breken */ });
    revalidatePath('/m/uitpakken');
    revalidatePath(`/m/uitpakken/${p.data.invoerId}`);
    return { data: { nieuweProducten: d.nieuwe_producten ?? 0, barcodes: d.barcodes ?? 0 } };
}

/** Waarom er nu niet geboekt mag worden, of null als het mag. Kan de stand niet gelezen worden, dan mag het niet. */
async function boekenMagNiet(s: Sessie, invoerId: string): Promise<string | null> {
    const svc = createServiceSupabase();
    const { data: kop, error } = await s.supabase.from('voorraad_invoer').select('ketting_id').eq('id', invoerId).eq('organization_id', s.orgId).maybeSingle();
    if (error) return ONLEESBAAR;
    if (!kop?.ketting_id) return 'Deze levering is niet gevonden.';
    const [modi, ketting] = await Promise.all([
        laadModi(svc).catch(() => null),
        svc.from('kantoor_ketens').select('soort, modus').eq('id', kop.ketting_id).eq('organization_id', s.orgId).maybeSingle(),
    ]);
    if (!modi || ketting.error) return ONLEESBAAR;
    return uitpakStand(modi, ketting.data as { soort: string; modus: string } | null) === 'echt' ? null : SCHADUW;
}

/**
 * Na "Klaar": de Ontvangst op het opdrachtenbord, met het oordeel van de
 * Ontvangstkeurder (software). Leest alleen; schrijft alleen op het bord.
 */
async function boekOntvangst(s: Sessie, invoerId: string): Promise<void> {
    const svc = createServiceSupabase();
    const { data: kop } = await svc.from('voorraad_invoer').select('ketting_id, leverancier_naam').eq('id', invoerId).eq('organization_id', s.orgId).maybeSingle();
    if (!kop?.ketting_id) return;
    const { data: rijen } = await svc.from('voorraad_invoer_regels')
        .select('bron_naam, winkel_product_id, ean, afgetikt_at, ontvangen_aantal, gefactureerd_aantal, afwijking, afwijking_notitie, overslaan')
        .eq('invoer_id', invoerId);
    const regels: OntvangstRegel[] = (rijen ?? []).filter((r) => !r.overslaan).map((r) => {
        const ontvangen = Number(r.ontvangen_aantal ?? 0);
        return {
            naam: String(r.bron_naam ?? 'regel'), productId: (r.winkel_product_id as string | null) ?? null, barcode: (r.ean as string | null) ?? null,
            afgetikt: Boolean(r.afgetikt_at), ontvangen, kapot: 0, gefactureerd: r.gefactureerd_aantal === null ? null : Number(r.gefactureerd_aantal),
            afwijkingNotitie: (r.afwijking_notitie as string | null) ?? (r.afwijking ? String(r.afwijking) : null),
            voorraadMutatie: ontvangen, mutatieBron: 'aftik', verkoopbaar: false,
        };
    });
    const oordeel = ontvangstkeurder(regels);
    const boek = dbBoek(svc);
    const [modi, { data: ketting }] = await Promise.all([laadModi(svc), svc.from('kantoor_ketens').select('soort, modus').eq('id', kop.ketting_id).eq('organization_id', s.orgId).maybeSingle()]);
    const modus = ketting ? standVan(modi, ketting as { soort: string; modus: string }) : 'schaduw';
    const basis = { orgId: s.orgId, ketenId: kop.ketting_id as string, kamer: 'ontvangst', onderwerp: String(kop.leverancier_naam ?? 'Levering'), modus };
    for (const wie of ['barcodekoppelaar', 'ontvangstboeker', 'statuswachter', 'manager']) {
        const o = await boek.open({ ...basis, wie });
        await o.klaar();
    }
    const keur = await boek.open({ ...basis, wie: 'ontvangstkeurder' });
    if (oordeel.goed) await keur.klaar({ uitkomst: { barcodeNogScannen: oordeel.barcodeNogScannen, creditnota: oordeel.creditnota } });
    else await keur.vast(oordeel.punten[0] ?? 'afgekeurd', { uitkomst: { punten: oordeel.punten } });
}
