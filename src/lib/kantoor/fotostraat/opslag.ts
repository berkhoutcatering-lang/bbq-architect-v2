/**
 * Fotostraat: opslaan en lezen. Schrijft alleen in kantoor_concepten (soort
 * 'foto') en in de privé-bucket kantoor-concepten, altijd in de map van de eigen
 * organisatie. Een origineel wordt nooit overschreven of gewist. Niets hiervan
 * komt op de site of de kassa.
 */
import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import sharp from 'sharp';
import { alles } from '@/lib/alles';
import { BUCKET } from '../content/conceptenServer';
import { bewerkFoto } from './bewerken';
import { MAX_BYTES, type FotoInhoud, type Fotoregel, type Keuze, type Productkeuze, type Start } from './gedeeld';
import { soortVanProduct, VASTE_STANDEN } from './standen';

/** Een fout die Mathijs zelf kan oplossen; de tekst gaat naar het scherm. */
export class FotoFout extends Error {
    constructor(bericht: string, readonly status = 422) { super(bericht); }
}

const LANG = 1200;
const map = (orgId: string, dag: string, fotoId: string) => `${orgId}/shoot/${dag}/${fotoId}`;
const vandaag = (nu: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Amsterdam' }).format(nu);

export async function laadProducten(sb: SupabaseClient, orgId: string): Promise<Productkeuze[]> {
    type Rij = { id: string; naam: string; type: string | null; voorraad: number | string | null; winkelprijs_incl_cents: number | null };
    const { data, error } = await alles<Rij>((a, b) => sb.from('winkel_producten').select('id, naam, type, voorraad, winkelprijs_incl_cents')
        .eq('organization_id', orgId).eq('actief', true).order('id').range(a, b));
    if (error) throw new Error(`producten lezen: ${error.message}`);
    const lijst = data.map((p) => ({ id: p.id, naam: p.naam, type: p.type, voorraad: p.voorraad === null ? null : Number(p.voorraad), prijsCents: p.winkelprijs_incl_cents }));
    /* Sommige producten staan er dubbel in; die met voorraad is de goede en staat bovenaan. */
    const opVoorraad = (p: Productkeuze) => ((p.voorraad ?? 0) > 0 ? 0 : 1);
    return lijst.sort((a, b) => opVoorraad(a) - opVoorraad(b) || a.naam.localeCompare(b.naam, 'nl'));
}

async function product(sb: SupabaseClient, orgId: string, id: string) {
    const { data, error } = await sb.from('winkel_producten').select('id, naam, type').eq('organization_id', orgId).eq('id', id).maybeSingle();
    if (error) throw new Error(`product lezen: ${error.message}`);
    if (!data) throw new FotoFout('Dit product bestaat niet meer.', 404);
    return data as { id: string; naam: string; type: string | null };
}

/** Geeft een uploadlink voor precies één bestand (twee bij HEIC). De telefoon stuurt de foto daar rechtstreeks heen. */
export async function startUpload(sb: SupabaseClient, orgId: string, v: { productId: string; heic: boolean }, nu = new Date()): Promise<Start> {
    await product(sb, orgId, v.productId);
    const fotoId = crypto.randomUUID(), dag = vandaag(nu), basis = map(orgId, dag, fotoId);
    const plek = async (naam: string) => {
        const pad = `${basis}/${naam}`;
        const { data, error } = await sb.storage.from(BUCKET).createSignedUploadUrl(pad, { upsert: false });
        if (error || !data) throw new Error(`uploadlink: ${error?.message ?? 'leeg'}`);
        return { pad, token: data.token };
    };
    return { fotoId, dag, bucket: BUCKET, jpeg: await plek('origineel.jpg'), heic: v.heic ? await plek('origineel.heic') : null };
}

/** Bewerkt een geüploade foto en legt hem als concept klaar. Nog eens aanroepen maakt geen tweede. */
export async function verwerkUpload(sb: SupabaseClient, orgId: string, v: { fotoId: string; dag: string; productId: string; heic: boolean }): Promise<{ id: string }> {
    const p = await product(sb, orgId, v.productId);
    const levering_sleutel = `shoot:${orgId}:${v.dag}`, product_sleutel = `${p.id}:${v.fotoId}`;
    const bestaand = async () => {
        const { data, error } = await sb.from('kantoor_concepten').select('id').eq('organization_id', orgId).eq('soort', 'foto')
            .eq('levering_sleutel', levering_sleutel).eq('product_sleutel', product_sleutel).maybeSingle();
        if (error) throw new Error(`foto zoeken: ${error.message}`);
        return data as { id: string } | null;
    };
    const al = await bestaand();
    if (al) return al;

    const basis = map(orgId, v.dag, v.fotoId), opslag = sb.storage.from(BUCKET), t0 = Date.now();
    const { data: blob, error: leesfout } = await opslag.download(`${basis}/origineel.jpg`);
    if (leesfout || !blob) throw new FotoFout('De foto is niet aangekomen. Probeer het opnieuw.', 404);
    if (blob.size > MAX_BYTES) throw new FotoFout('Deze foto is groter dan 50 MB.', 413);
    const bron = Buffer.from(await blob.arrayBuffer()), soort = soortVanProduct(p.type);

    let r: Awaited<ReturnType<typeof bewerkFoto>>, voorKlein: Buffer;
    try {
        r = await bewerkFoto(bron, { standen: VASTE_STANDEN, soort, producten: 1 });
        voorKlein = await sharp(bron).rotate().resize(LANG, LANG, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer();
    } catch (e) {
        console.error('[fotostraat] bewerken mislukt', e);
        throw new FotoFout('Dit bestand is niet als foto te lezen. Kies een andere foto.');
    }
    const na = () => sharp(r.rgb, { raw: { width: r.b, height: r.h, channels: 3 } });
    const bestanden = {
        'na.jpg': await na().withIccProfile('srgb').jpeg({ quality: 90, chromaSubsampling: '4:4:4' }).toBuffer(),
        'voor-klein.jpg': voorKlein,
        'na-klein.jpg': await na().resize(LANG, LANG, { fit: 'inside', withoutEnlargement: true }).withIccProfile('srgb').jpeg({ quality: 85 }).toBuffer(),
    };
    for (const [naam, data] of Object.entries(bestanden)) {
        const { error } = await opslag.upload(`${basis}/${naam}`, data, { contentType: 'image/jpeg', upsert: true });
        if (error) throw new Error(`${naam} opslaan: ${error.message}`);
    }

    const opmerkingen = [...r.meldingen];
    if (v.heic) opmerkingen.push('De foto kwam binnen als HEIC en is omgezet; daarbij kan de kleur iets veranderen.');
    if (Math.min(r.b, r.h) < 1080) opmerkingen.push(`De foto is klein (${r.b} × ${r.h}); niet alle maten zijn straks mogelijk.`);
    const inhoud: FotoInhoud = {
        fotoId: v.fotoId, product: { id: p.id, naam: p.naam }, soort, keuze: null, standen: VASTE_STANDEN, ms: Date.now() - t0, bytes: 0, maat: { b: r.b, h: r.h },
        paden: { origineel: `${basis}/origineel.jpg`, heic: v.heic ? `${basis}/origineel.heic` : null, na: `${basis}/na.jpg`, voorKlein: `${basis}/voor-klein.jpg`, naKlein: `${basis}/na-klein.jpg` },
    };
    const { data: lijst } = await opslag.list(basis);
    inhoud.bytes = (lijst ?? []).reduce((n, f) => n + Number(f.metadata?.size ?? 0), 0);
    const { data, error } = await sb.from('kantoor_concepten').insert({
        organization_id: orgId, levering_sleutel, soort: 'foto', product_sleutel, titel: p.naam, status: 'concept', inhoud, bestand_pad: inhoud.paden.na, opmerkingen,
    }).select('id').single();
    if (error?.code === '23505') { const ander = await bestaand(); if (ander) return ander; }
    if (error) throw new Error(`foto bewaren: ${error.message}`);
    return data as { id: string };
}

export async function laadFotos(sb: SupabaseClient, orgId: string): Promise<Fotoregel[]> {
    const { data, error } = await sb.from('kantoor_concepten').select('id, status, inhoud, opmerkingen, created_at')
        .eq('organization_id', orgId).eq('soort', 'foto').order('created_at', { ascending: false }).limit(100);
    if (error) throw new Error(`foto's lezen: ${error.message}`);
    const rijen = (data ?? []) as { id: string; status: Fotoregel['status']; inhoud: FotoInhoud; opmerkingen: unknown; created_at: string }[];
    if (rijen.length === 0) return [];
    const { data: links, error: linkfout } = await sb.storage.from(BUCKET).createSignedUrls(rijen.flatMap((r) => [r.inhoud.paden.voorKlein, r.inhoud.paden.naKlein]), 3600);
    if (linkfout) throw new Error(`foto's tonen: ${linkfout.message}`);
    const url = new Map((links ?? []).map((l) => [l.path, l.signedUrl]));
    return rijen.map((r) => ({
        id: r.id, status: r.status, keuze: r.inhoud.keuze, product: r.inhoud.product, maat: r.inhoud.maat, gemaakt: r.created_at,
        opmerkingen: Array.isArray(r.opmerkingen) ? r.opmerkingen.map(String) : [],
        voorUrl: url.get(r.inhoud.paden.voorKlein) || null, naUrl: url.get(r.inhoud.paden.naKlein) || null,
    }));
}

/** Hoeveel opslag de fotostraat zelf gebruikt; de rest van de app telt hier niet mee. */
export async function gebruikteRuimte(sb: SupabaseClient, orgId: string): Promise<number> {
    const { data, error } = await alles<{ bytes: unknown }>((a, b) => sb.from('kantoor_concepten').select('id, bytes:inhoud->bytes')
        .eq('organization_id', orgId).eq('soort', 'foto').order('id').range(a, b));
    if (error) throw new Error(`ruimte lezen: ${error.message}`);
    return data.reduce((n, r) => n + Number(r.bytes ?? 0), 0);
}

/** Mathijs kiest. Terugkomen op een keuze mag altijd; alle bestanden blijven staan. */
export async function kiesFoto(sb: SupabaseClient, orgId: string, id: string, keuze: Keuze): Promise<void> {
    const { data, error } = await sb.from('kantoor_concepten').select('inhoud').eq('organization_id', orgId).eq('soort', 'foto').eq('id', id).maybeSingle();
    if (error) throw new Error(`foto lezen: ${error.message}`);
    if (!data) throw new FotoFout('Deze foto bestaat niet meer.', 404);
    const oud = data.inhoud as FotoInhoud, gekozen = keuze === 'geen' ? null : keuze;
    const { error: e } = await sb.from('kantoor_concepten').update({
        status: gekozen ? 'goedgekeurd' : 'afgekeurd', inhoud: { ...oud, keuze: gekozen },
        bestand_pad: gekozen === 'voor' ? oud.paden.origineel : oud.paden.na, updated_at: new Date().toISOString(),
    }).eq('organization_id', orgId).eq('id', id);
    if (e) throw new Error(`keuze bewaren: ${e.message}`);
}
