/**
 * Uitpakscherm — server actions (agentenkantoor, inkoop en ontvangst).
 *
 * Scannen en aftikken schrijven alleen naar de regels van het concept.
 * De voorraad gaat pas omhoog bij "Klaar": kantoor_ontvangst_klaar, één
 * transactie, en alleen als het kantoor op echt staat (uitpakStand).
 * Barcodes komen alleen uit de scan van Mathijs.
 *
 * Wie er binnen mag staat in ./toegang. Iemand die alleen telt is geen lid: lezen gaat dan
 * via s.lees (altijd met organization_id), schrijven via kantoor_tel_zet.
 */

'use server';

import { dbBoek } from '@/lib/kantoor/hotel/opdrachten';
import { laadModi, standVan, uitpakStand } from '@/lib/kantoor/schaduw';
import { ontvangstkeurder, type OntvangstRegel } from '@/lib/kantoor/hotel/reviewers';
import { z } from 'zod';
import { revalidatePath } from 'next/cache';
import { createServiceSupabase } from '@/lib/supabase-server';
import { besteProducten, legVerschillenVoor, werkVragenBij } from '@/lib/kantoor/dossier/telling';
import { verpakkingBotst } from '@/lib/voorraad/invoer';
import { aftikken } from '@/lib/kantoor/ontvangst/aftik';
import { magKoppelen, verwerkScan, type BekendProduct, type ScanRegel, type ScanUitslag } from '@/lib/kantoor/ontvangst/scan';
import { kopFout, NIET_TELLEN, telSessie, TERUGGEDRAAID, type Kop, type TelSessie } from './toegang';

type Uit<T = unknown> = { data: T } | { error: string };

/** De regels van een open levering uit het kantoor, met de barcode van het product. */
async function laadScanRegels(s: TelSessie, invoerId: string): Promise<{ regels: ScanRegel[]; magKoppelen: boolean } | { error: string }> {
    const { data: kop } = await s.lees.from('voorraad_invoer').select('status, ketting_id, dossier_id')
        .eq('id', invoerId).eq('organization_id', s.orgId).maybeSingle();
    const fout = kopFout(s, kop as Kop | null);
    if (fout) return { error: fout };
    const { data: rijen, error } = await s.lees.from('voorraad_invoer_regels')
        .select('id, bron_naam, naam:concept->>naam, winkel_product_id, ean, winkel_producten(ean)')
        .eq('invoer_id', invoerId).eq('organization_id', s.orgId).eq('overslaan', false);
    if (error) return { error: 'De regels zijn nu niet te lezen. Probeer het zo nog eens.' };
    const regels: ScanRegel[] = (rijen ?? []).map((r) => {
        const p = r.winkel_producten as unknown as { ean: string | null } | null;
        return { id: r.id as string, naam: (r.naam as string | null) ?? (r.bron_naam as string), productId: (r.winkel_product_id as string | null) ?? null, productEan: p?.ean ?? null, ean: (r.ean as string | null) ?? null };
    });
    /* Op een levering van het kantoor komt een barcode alleen van de eigenaar. De database houdt dat ook tegen. */
    return { regels, magKoppelen: s.eigenaar || !kop?.dossier_id };
}

/** Alleen de producten met precies deze barcode: genoeg om dubbel en "niet op de lijst" te zien. */
async function productenMetCode(s: TelSessie, code: string): Promise<BekendProduct[]> {
    const { data } = await s.lees.from('winkel_producten').select('id, naam, ean').eq('organization_id', s.orgId).eq('ean', code).limit(5);
    return (data ?? []) as BekendProduct[];
}

const Id = z.string().uuid();

export async function scan(input: unknown): Promise<Uit<ScanUitslag>> {
    const p = z.object({ invoerId: Id, code: z.string().trim().min(1).max(40) }).safeParse(input);
    if (!p.success) return { error: 'Geen geldige scan.' };
    const s = await telSessie();
    if (!s) return { error: 'Log opnieuw in.' };
    const l = await laadScanRegels(s, p.data.invoerId);
    if ('error' in l) return l;
    const code = p.data.code.replace(/\s+/g, '');
    const uit = verwerkScan(code, l.regels, await productenMetCode(s, code));
    if (uit.soort === 'koppel' && !l.magKoppelen) return { data: { soort: 'onbekend', melding: 'Deze barcode ken ik nog niet. De eigenaar koppelt hem later. Tik het product aan en tel gewoon door.' } };
    return { data: uit };
}

export async function koppel(input: unknown): Promise<Uit<{ regelId: string; code: string }>> {
    const p = z.object({ invoerId: Id, regelId: Id, code: z.string().trim().min(1).max(40) }).safeParse(input);
    if (!p.success) return { error: 'Geen geldige koppeling.' };
    const s = await telSessie();
    if (!s) return { error: 'Log opnieuw in.' };
    const l = await laadScanRegels(s, p.data.invoerId);
    if ('error' in l) return l;
    if (!l.magKoppelen) return { error: 'Alleen de eigenaar koppelt een barcode.' };
    const code = p.data.code.replace(/\s+/g, '');
    const mag = magKoppelen(code, p.data.regelId, l.regels, await productenMetCode(s, code));
    if ('melding' in mag) return { error: mag.melding };
    const { error } = await s.supabase.from('voorraad_invoer_regels').update({ ean: mag.code, ean_gescand: true })
        .eq('id', p.data.regelId).eq('invoer_id', p.data.invoerId).eq('organization_id', s.orgId);
    if (error) return { error: schrijffout(error) };
    revalidatePath(`/m/uitpakken/${p.data.invoerId}`);
    return { data: { regelId: p.data.regelId, code: mag.code } };
}

const schrijffout = (e: { code?: string; message: string }) => (e.code === '42501' ? NIET_TELLEN : e.code === 'WV008' ? 'Deze levering is al geboekt.' : e.code === 'WV037' ? TERUGGEDRAAID : e.message);

/** De telling is al bewaard. Lukt dit niet, dan zet "Klaar met tellen" het alsnog recht. */
async function vragenBij(orgId: string) {
    try {
        await werkVragenBij(createServiceSupabase(), orgId);
        revalidatePath('/kantoor/besluiten');
    } catch (e) { console.error('[uitpakken] vragen bijwerken', e instanceof Error ? e.message : (e as { message?: string }).message); }
}

/** De regel om te tellen, of waarom dat niet kan. */
async function telRegel(s: TelSessie, invoerId: string, regelId: string): Promise<{ gefactureerd: number | null; kapotFoto: string | null } | { error: string }> {
    const { data: regel } = await s.lees.from('voorraad_invoer_regels').select('gefactureerd_aantal, kapot_foto, voorraad_invoer!inner(status, ketting_id, dossier_id, organization_id)')
        .eq('id', regelId).eq('invoer_id', invoerId).eq('organization_id', s.orgId).maybeSingle();
    const kop = regel?.voorraad_invoer as unknown as (Kop & { organization_id: string }) | undefined;
    if (!regel || kop?.organization_id !== s.orgId) return { error: 'Deze regel is niet gevonden.' };
    const fout = kopFout(s, kop) ?? (kop.dossier_id && !s.magTellen ? NIET_TELLEN : null);
    if (fout) return { error: fout };
    return { gefactureerd: regel.gefactureerd_aantal === null ? null : Number(regel.gefactureerd_aantal), kapotFoto: (regel.kapot_foto as string | null) ?? null };
}

/** Bewaart de telling van één regel. Wie telt en wanneer: bij een teller vult de database dat in. */
async function schrijfTelling(s: TelSessie, invoerId: string, regelId: string, velden: Record<string, number | string | null>) {
    if (s.alleenTellen) return (await s.supabase.rpc('kantoor_tel_zet', { p_invoer: invoerId, p_regel: regelId, p_velden: velden })).error;
    const geteld = velden.ontvangen_aantal !== null;
    return (await s.supabase.from('voorraad_invoer_regels').update({ ...velden, afgetikt_at: geteld ? new Date().toISOString() : null, afgetikt_door: geteld ? s.user.id : null })
        .eq('id', regelId).eq('invoer_id', invoerId).eq('organization_id', s.orgId)).error;
}

const Aantal = z.number().int().min(0).max(10000);
/** Foto als data-URL, in de browser al verkleind. */
const Foto = z.string().max(900_000).regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/);

export async function tikAf(input: unknown): Promise<Uit<{ regelId: string }>> {
    const p = z.object({
        invoerId: Id, regelId: Id, dozen: Aantal, inhoud: Aantal, los: Aantal, kapot: Aantal,
        foto: Foto.nullable().optional(), notitie: z.string().max(500).nullable().optional(),
    }).safeParse(input);
    if (!p.success) return { error: 'Vul hele aantallen in.' };
    const s = await telSessie();
    if (!s) return { error: 'Log opnieuw in.' };
    const regel = await telRegel(s, p.data.invoerId, p.data.regelId);
    if ('error' in regel) return regel;
    const { dozen, inhoud, los, kapot, foto } = p.data;
    let kapotFoto = kapot > 0 ? regel.kapotFoto : null;
    const a = aftikken(regel.gefactureerd, { dozen, inhoud, los, kapot, foto: Boolean(foto || kapotFoto), notitie: p.data.notitie });
    if (a.ok === false) return { error: a.melding };
    if (kapot > 0 && foto) {
        const pad = `${s.orgId}/kantoor/${crypto.randomUUID()}.jpg`;
        const { error } = await s.lees.storage.from('voorraad-fotos').upload(pad, Buffer.from(foto.slice(foto.indexOf(',') + 1), 'base64'), { contentType: 'image/jpeg' });
        if (error) return { error: 'De foto is niet bewaard. Probeer het nog eens.' };
        kapotFoto = pad;
    }
    const error = await schrijfTelling(s, p.data.invoerId, p.data.regelId, {
        geteld_dozen: dozen, geteld_inhoud: inhoud || null, geteld_los: los, geteld_kapot: kapot, kapot_foto: kapotFoto,
        ontvangen_aantal: a.aftik.ontvangen, afwijking: a.aftik.afwijking, afwijking_notitie: a.aftik.notitie,
    });
    if (error) return { error: schrijffout(error) };
    await vragenBij(s.orgId);
    revalidatePath(`/m/uitpakken/${p.data.invoerId}`);
    return { data: { regelId: p.data.regelId } };
}

/* ---------- Koppelen: welk product is dit? Alleen de eigenaar, de database controleert dat. ---------- */

export interface Productkeuze { id: string; naam: string; /** Waarom dit het waarschijnlijk niet is: blik tegenover fles, of een andere maat. */ letOp?: string }

/** De producten die het meest lijken op de naam of zoekwoorden. */
export async function zoekProduct(input: unknown): Promise<Uit<Productkeuze[]>> {
    const p = z.object({ tekst: z.string().trim().min(1).max(200), factuur: z.string().max(500).optional() }).safeParse(input);
    if (!p.success) return { error: 'Typ een naam.' };
    const s = await telSessie();
    if (!s) return { error: 'Log opnieuw in.' };
    if (s.alleenTellen) return { error: 'Alleen de eigenaar koppelt een product.' };
    const alle: Productkeuze[] = [];
    for (let van = 0; ; van += 1000) {
        const { data, error } = await s.supabase.from('winkel_producten').select('id, naam').eq('organization_id', s.orgId).order('id').range(van, van + 999);
        if (error) return { error: 'De producten zijn nu niet te lezen.' };
        alle.push(...((data ?? []) as Productkeuze[]));
        if ((data ?? []).length < 1000) break;
    }
    const factuur = p.data.factuur ?? p.data.tekst;
    return { data: besteProducten(p.data.tekst, alle, factuur).map((x) => { const letOp = verpakkingBotst(factuur, x.naam); return letOp ? { ...x, letOp } : x; }) };
}

export async function koppelProduct(input: unknown): Promise<Uit<{ regels: number }>> {
    const p = z.object({ invoerId: Id, regelId: Id, productId: Id, perEenheid: z.number().positive().max(10000) }).safeParse(input);
    if (!p.success) return { error: 'Kies een product en vul in hoeveel stuks er in één zitten.' };
    const s = await telSessie();
    if (!s) return { error: 'Log opnieuw in.' };
    const { data, error } = await s.supabase.rpc('kantoor_koppeling_zet', { p_org: s.orgId, p_regel: p.data.regelId, p_product: p.data.productId, p_factor: p.data.perEenheid });
    if (error) return { error: error.code === '42501' ? 'Alleen de eigenaar koppelt een product.' : 'Dit is niet bewaard. Ververs de pagina en probeer het nog eens.' };
    await vragenBij(s.orgId);
    revalidatePath(`/m/uitpakken/${p.data.invoerId}`);
    return { data: { regels: Number(data) } };
}

/** Alles geteld: elk verschil wordt één vraag op de besluitenlijst. Er wordt niets geboekt. */
export async function geteld(input: unknown): Promise<Uit<{ verschillen: number }>> {
    const p = z.object({ invoerId: Id }).safeParse(input);
    if (!p.success) return { error: 'validation' };
    const s = await telSessie();
    if (!s) return { error: 'Log opnieuw in.' };
    const { data: mag } = await s.supabase.rpc('kantoor_mag_tellen', { p_org: s.orgId });
    if (mag !== true) return { error: NIET_TELLEN };
    const svc = createServiceSupabase();
    const { data: kop, error } = await svc.from('voorraad_invoer').select('status, dossier_id').eq('id', p.data.invoerId).eq('organization_id', s.orgId).maybeSingle();
    if (error || !kop?.dossier_id) return { error: 'Deze levering is niet gevonden.' };
    if (kop.status !== 'concept') return { error: 'Deze levering is al geboekt.' };
    const { data: rijen, error: e2 } = await svc.from('voorraad_invoer_regels').select('volgorde, bron_naam, gefactureerd_aantal, ontvangen_aantal, geteld_kapot, afgetikt_at, overslaan').eq('invoer_id', p.data.invoerId);
    if (e2 || !rijen) return { error: 'De telling is nu niet te lezen.' };
    const regels = rijen.filter((r) => !r.overslaan);
    if (!regels.length || regels.some((r) => !r.afgetikt_at || r.ontvangen_aantal === null)) return { error: 'Nog niet alles is geteld.' };
    try {
        const n = await legVerschillenVoor(svc, s.orgId, kop.dossier_id as string, p.data.invoerId, regels.map((r) => ({
            regel: Number(r.volgorde), naam: String(r.bron_naam), gefactureerd: r.gefactureerd_aantal === null ? null : Number(r.gefactureerd_aantal), ontvangen: Number(r.ontvangen_aantal), kapot: Number(r.geteld_kapot ?? 0),
        })));
        revalidatePath('/kantoor/besluiten');
        return { data: { verschillen: n } };
    } catch (e) {
        console.error('[uitpakken] verschillen', e instanceof Error ? e.message : (e as { message?: string }).message);
        return { error: 'Je telling is bewaard, maar de verschillen staan nog niet allemaal op de lijst. Probeer het zo nog eens.' };
    }
}

/** Zet een regel terug op open (verkeerd afgetikt). */
export async function tikTerug(input: unknown): Promise<Uit<{ regelId: string }>> {
    const p = z.object({ invoerId: Id, regelId: Id }).safeParse(input);
    if (!p.success) return { error: 'validation' };
    const s = await telSessie();
    if (!s) return { error: 'Log opnieuw in.' };
    const regel = await telRegel(s, p.data.invoerId, p.data.regelId);
    if ('error' in regel) return regel;
    const error = await schrijfTelling(s, p.data.invoerId, p.data.regelId, {
        ontvangen_aantal: null, geteld_dozen: null, geteld_inhoud: null, geteld_los: null, geteld_kapot: null, afwijking: null, afwijking_notitie: null,
    });
    if (error) return { error: schrijffout(error) };
    await vragenBij(s.orgId);
    revalidatePath(`/m/uitpakken/${p.data.invoerId}`);
    return { data: { regelId: p.data.regelId } };
}

const SCHADUW = 'Het kantoor kijkt nu alleen mee. Je telling is bewaard, de voorraad is niet veranderd.';
const ONLEESBAAR = 'Ik kan nu niet zien of dit op echt staat. Er is niets geboekt. Probeer het zo nog eens.';

const FOUT: Record<string, string> = {
    WV031: 'Deze levering hoort bij een dossier. Die boekt het kantoor, niet dit scherm.',
    WV033: SCHADUW,
    WV008: 'Deze levering is al geboekt.',
    WV010: 'Nog niet alles is afgetikt.',
};

export async function klaar(input: unknown): Promise<Uit<{ nieuweProducten: number; barcodes: number }>> {
    const p = z.object({ invoerId: Id }).safeParse(input);
    if (!p.success) return { error: 'validation' };
    const s = await telSessie();
    if (!s) return { error: 'Log opnieuw in.' };
    if (s.alleenTellen) return { error: 'Alleen de eigenaar boekt een levering.' };
    /* Kan de stand niet gelezen worden, dan boeken we niet. */
    const stand = await uitpakStand(createServiceSupabase(), s.orgId, p.data.invoerId).catch(() => null);
    if (stand !== 'echt') return { error: stand ? SCHADUW : ONLEESBAAR };
    const { data, error } = await s.supabase.rpc('kantoor_ontvangst_klaar', { p_org: s.orgId, p_invoer_id: p.data.invoerId });
    if (error) return { error: error.code === 'WV011' || error.code === 'WV009' ? error.message : FOUT[error.code ?? ''] ?? error.message };
    const d = (data ?? {}) as { nieuwe_producten?: number; barcodes?: number };
    await boekOntvangst(s, p.data.invoerId).catch(() => { /* het bord mag nooit iets breken */ });
    revalidatePath('/m/uitpakken');
    revalidatePath(`/m/uitpakken/${p.data.invoerId}`);
    return { data: { nieuweProducten: d.nieuwe_producten ?? 0, barcodes: d.barcodes ?? 0 } };
}

/**
 * Na "Klaar": de Ontvangst op het opdrachtenbord, met het oordeel van de
 * Ontvangstkeurder (software). Leest alleen; schrijft alleen op het bord.
 */
async function boekOntvangst(s: TelSessie, invoerId: string): Promise<void> {
    const svc = createServiceSupabase();
    const { data: kop } = await svc.from('voorraad_invoer').select('ketting_id, leverancier_naam').eq('id', invoerId).eq('organization_id', s.orgId).maybeSingle();
    if (!kop?.ketting_id) return;
    const { data: rijen } = await svc.from('voorraad_invoer_regels')
        .select('bron_naam, winkel_product_id, ean, afgetikt_at, ontvangen_aantal, geteld_kapot, gefactureerd_aantal, afwijking, afwijking_notitie, overslaan')
        .eq('invoer_id', invoerId);
    const regels: OntvangstRegel[] = (rijen ?? []).filter((r) => !r.overslaan).map((r) => {
        const ontvangen = Number(r.ontvangen_aantal ?? 0);
        return {
            naam: String(r.bron_naam ?? 'regel'), productId: (r.winkel_product_id as string | null) ?? null, barcode: (r.ean as string | null) ?? null,
            afgetikt: Boolean(r.afgetikt_at), ontvangen, kapot: Number(r.geteld_kapot ?? 0), gefactureerd: r.gefactureerd_aantal === null ? null : Number(r.gefactureerd_aantal),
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
