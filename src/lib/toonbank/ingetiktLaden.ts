/**
 * Laden voor Toonbank → Ingetikt. Alleen lezen, met de sessie van de gebruiker
 * (RLS). Mislukt een deel van de bonregels, dan komt er een fout terug en geen
 * halve telling: een half cijfer ziet eruit als een heel cijfer.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { krijgtStreepjescode, productenOpKassa, type CodeProductRij, type KassaArtikel, type KassaSlot } from '@/lib/winkel/streepjescodes';
import type { KassaArtikelRij, KassaRegelRij } from './ingetikt';

/** De database geeft er hooguit 1000 per keer. */
const PAGINA = 1000;

type Antwoord = PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>;

async function alles(vraag: (van: number, tot: number) => Antwoord): Promise<{ rijen: Record<string, unknown>[]; fout: string | null }> {
    const rijen: Record<string, unknown>[] = [];
    /* Door tot een lege pagina: ook als de database er minder dan PAGINA per keer geeft, mist er niets. */
    for (let van = 0; ;) {
        const { data, error } = await vraag(van, van + PAGINA - 1);
        if (error) return { rijen: [], fout: error.message };
        if (!data?.length) return { rijen, fout: null };
        rijen.push(...(data as Record<string, unknown>[]));
        van += data.length;
    }
}

const getal = (v: unknown): number | null => (v == null || !Number.isFinite(Number(v)) ? null : Number(v));
const tekst = (v: unknown): string | null => (v == null ? null : String(v));

export interface IngetiktBron {
    /** Null als de bonregels niet (helemaal) te laden waren. */
    regels: KassaRegelRij[] | null;
    /** Null als de artikelen niet te laden waren. */
    artikelen: KassaArtikelRij[] | null;
    /** Wanneer de laatste kassabon hier binnenkwam (ISO), of null als dat niet bekend is. */
    laatsteBon: string | null;
    /** Kassabonnen die nog niet verwerkt zijn en dus in geen enkel cijfer zitten; null = niet bekend. */
    wachtend: number | null;
    /** De teller op het tabblad Te controleren; null = niet bekend. */
    teControleren: number | null;
    /** Stap K1: staat het meeschrijven aan? Null als de database het nog niet kent. */
    metenAan: boolean | null;
    /** De meetregels vanaf de eerste dag; null als ze niet te laden waren. */
    meetregels: unknown[] | null;
}

export interface TeScannen { zonderCode: number; metCode: number; nietOpKassa: number }

/** Hoeveel losse producten de kassa nog niet met de scanner kan vinden; null als het niet te laden was. */
export async function laadTeScannen(sb: SupabaseClient, orgId: string): Promise<TeScannen | null> {
    const [producten, artikelen, slots] = await Promise.all([
        alles((van, tot) => sb.from('winkel_producten').select('id, naam, type, ean, actief, eenheid, binnen_per_sticker, prijscode_nr').eq('organization_id', orgId).eq('actief', true).order('id').range(van, tot)),
        alles((van, tot) => sb.from('winkel_artikelen').select('id, kanalen, prijs_cents').eq('organization_id', orgId).eq('actief', true).order('id').range(van, tot)),
        alles((van, tot) => sb.from('winkel_artikel_slots').select('id, artikel_id, standaard_product_id, hoeveelheid').order('id').range(van, tot)),
    ]);
    if (producten.fout || artikelen.fout || slots.fout) return null;
    const opKassa = productenOpKassa(artikelen.rijen as unknown as KassaArtikel[], slots.rijen as unknown as KassaSlot[]);
    const los = (producten.rijen as unknown as CodeProductRij[]).filter(krijgtStreepjescode);
    return {
        zonderCode: los.filter((p) => opKassa.has(p.id) && !p.ean).length,
        metCode: los.filter((p) => opKassa.has(p.id) && p.ean).length,
        nietOpKassa: los.filter((p) => !opKassa.has(p.id)).length,
    };
}

export async function laadIngetikt(sb: SupabaseClient, orgId: string, vanaf: string): Promise<IngetiktBron> {
    const [regels, artikelen, laatste, wachtend, controleren, meten, meetregels] = await Promise.all([
        alles((van, tot) => sb.from('toonbank_bon_regels')
            .select('id, bon_id, soort, naam, prijs_bron, artikel_id, aantal, stuk_cents, bedrag_cents, btw, toonbank_bonnen!inner(bedrijfsdag, soort, status, kanaal)')
            .eq('organization_id', orgId)
            .eq('soort', 'verkoop')
            .eq('toonbank_bonnen.status', 'afgerond')
            .gte('toonbank_bonnen.bedrijfsdag', vanaf)
            .order('id', { ascending: true })
            .range(van, tot)),
        alles((van, tot) => sb.from('winkel_artikelen')
            .select('id, naam, prijs_cents, actief, kanalen, verkoop_per')
            .eq('organization_id', orgId)
            .order('id', { ascending: true })
            .range(van, tot)),
        sb.from('toonbank_bonnen').select('ontvangen_at').eq('organization_id', orgId)
            .order('ontvangen_at', { ascending: false }).limit(1).maybeSingle(),
        sb.from('toonbank_journaal').select('id', { count: 'exact', head: true }).eq('organization_id', orgId)
            .in('soort', ['bon', 'tegenbon']).in('verwerk_status', ['wacht', 'fout']),
        sb.from('toonbank_journaal').select('id', { count: 'exact', head: true }).eq('organization_id', orgId)
            .in('verwerk_status', ['fout', 'conflict']),
        sb.from('winkel_instellingen').select('toonbank_meten_aan').eq('organization_id', orgId).maybeSingle(),
        alles((van, tot) => sb.from('toonbank_meetregels')
            .select('meet_id, soort, moment, app_versie, online, bon_id, gegevens')
            .eq('organization_id', orgId)
            .in('soort', ['scan', 'zoek', 'open_ingave'])
            .gte('moment', vanaf)
            .order('meet_id', { ascending: true })
            .range(van, tot)),
    ]);
    if (regels.fout) console.error('[ingetikt] bonregels laden mislukt:', regels.fout);
    if (artikelen.fout) console.error('[ingetikt] artikelen laden mislukt:', artikelen.fout);
    if (laatste.error) console.error('[ingetikt] laatste bon laden mislukt:', laatste.error.message);
    if (wachtend.error) console.error('[ingetikt] wachtende bonnen tellen mislukt:', wachtend.error.message);

    return {
        regels: regels.fout ? null : regels.rijen.map((r) => {
            const bon = (Array.isArray(r.toonbank_bonnen) ? r.toonbank_bonnen[0] : r.toonbank_bonnen) as Record<string, unknown>;
            return {
                bon_id: String(r.bon_id),
                bedrijfsdag: String(bon.bedrijfsdag),
                bonsoort: String(bon.soort),
                status: String(bon.status),
                kanaal: String(bon.kanaal),
                soort: String(r.soort),
                naam: tekst(r.naam),
                prijs_bron: tekst(r.prijs_bron),
                artikel_id: tekst(r.artikel_id),
                aantal: getal(r.aantal),
                stuk_cents: getal(r.stuk_cents),
                bedrag_cents: Number(r.bedrag_cents),
                btw_pct: (Array.isArray(r.btw) ? r.btw as { pct?: unknown }[] : []).map((b) => getal(b.pct)).filter((p): p is number => p !== null),
            };
        }),
        artikelen: artikelen.fout ? null : artikelen.rijen.map((a) => ({
            naam: String(a.naam),
            prijs_cents: getal(a.prijs_cents),
            actief: a.actief === true,
            kanalen: Array.isArray(a.kanalen) ? a.kanalen.map(String) : [],
            verkoop_per: tekst(a.verkoop_per),
        })),
        laatsteBon: laatste.error ? null : tekst(laatste.data?.ontvangen_at),
        wachtend: wachtend.error ? null : wachtend.count ?? null,
        teControleren: controleren.error ? null : controleren.count ?? null,
        /* Zonder de migratie van stap K1 geven beide een fout: dan blijft het blok weg. */
        metenAan: meten.error || !meten.data ? null : (meten.data as { toonbank_meten_aan?: unknown }).toonbank_meten_aan === true,
        meetregels: meetregels.fout ? null : meetregels.rijen,
    };
}
