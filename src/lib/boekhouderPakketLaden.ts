/**
 * Haalt alles voor het boekhouderpakket op en maakt het. De enige plek die dat doet: de download, de zip en de
 * mail roepen allemaal `laadPakket` aan. Lukt er iets niet, dan komt er geen half pakket maar een melding.
 *
 * Server-side; krijgt een Supabase-client mee (RLS blijft gelden).
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { alles, type Antwoord } from '@/lib/alles';
import { maakPakket, type Pakket, type PakketBon, type PakketPeriode } from '@/lib/boekhouderPakket';
import type { PdfRit } from '@/lib/boekhouderPdf';
import { laadAangifteBronnen } from '@/lib/btwAangifteBronnen';
import { computeBtwAangifte, type KassaRegel } from '@/lib/financeAnalytics';
import { teltAlsOmzet } from '@/lib/jaaromzet';
import { bedragAftrekbaar } from '@/lib/ritten-tarieven';
import { plural } from '@/lib/utils';

export interface GeladenPakket {
    ok: true;
    pakket: Pakket;
    bonnen: PakketBon[];
    /** De facturen die in het pakket staan, om te vergrendelen. */
    factuurIds: number[];
    kassa: KassaRegel[];
    boekhouder_email: string;
}
export interface GeenPakket { ok: false; status: 400 | 500; error: string }

interface Rit { datum: string; vertrek_adres: string | null; aankomst_adres: string | null; kilometers: number | null; prive_omleiding_km: number | null; zakelijk: boolean | null; doel: string | null; event: { name?: string } | { name?: string }[] | null }
interface Voorraad { current_stock: number | null; last_price_eur: number | null; purchase_price: number | null }

const BON_VELDEN = 'id, datum, winkel, totaal_bedrag, netto_bedrag, btw_laag_bedrag, btw_hoog_bedrag, rgs_code, rgs_category_label, ai_classify_status, notities, leverancier:leverancier_id (naam), event:event_id (name)';

export async function laadPakket(sb: SupabaseClient, orgId: string, periode: PakketPeriode, { metFotos = false } = {}): Promise<GeladenPakket | GeenPakket> {
    const { start, eind } = periode;
    const mis = (wat: string, fout: { message: string }): GeenPakket => ({ ok: false, status: 500, error: `${wat} niet te lezen: ${fout.message}. Er is geen pakket gemaakt.` });
    const [bronnen, bonnen, codes, ritten, voorraad, org, instellingen] = await Promise.all([
        laadAangifteBronnen(sb, orgId, start, eind),
        alles<PakketBon>((van, tot) => sb.from('bonnen').select(metFotos ? `${BON_VELDEN}, image_url` : BON_VELDEN).eq('organization_id', orgId)
            .gte('datum', start).lte('datum', eind).order('datum').order('id').range(van, tot) as unknown as Antwoord<PakketBon>),
        alles<{ id: number; rgs_code: string | null }>((van, tot) => sb.from('facturen').select('id, rgs_code').eq('organization_id', orgId)
            .gte('datum', start).lte('datum', eind).order('id').range(van, tot)),
        alles<Rit>((van, tot) => sb.from('ritten').select('datum, vertrek_adres, aankomst_adres, kilometers, prive_omleiding_km, zakelijk, doel, event:event_id (name)').eq('organization_id', orgId)
            .eq('zakelijk', true).gte('datum', start).lte('datum', eind).order('datum').order('id').range(van, tot) as unknown as Antwoord<Rit>),
        alles<Voorraad>((van, tot) => sb.from('inventory').select('current_stock, last_price_eur, purchase_price').eq('organization_id', orgId).order('id').range(van, tot)),
        sb.from('organizations').select('name, boekhouder_naam, boekhouder_email, bonnen_retentie_jaar').eq('id', orgId).single(),
        sb.from('settings').select('btw_nummer').eq('organization_id', orgId).limit(1).maybeSingle(),
    ]);
    if (bronnen.fout) return mis('Btw-cijfers', { message: bronnen.fout });
    /* Zonder kassa zouden de omzet en de btw te laag zijn. */
    if (bronnen.kassa_fout) return { ok: false, status: 500, error: `${bronnen.kassa_fout}. Er is geen pakket gemaakt.` };
    for (const [wat, res] of [['Bonnen', bonnen], ['Facturen', codes], ['Ritten', ritten], ['Voorraad', voorraad], ['Bedrijfsgegevens', org], ['Instellingen', instellingen]] as const) {
        if (res.error) return mis(wat, res.error);
    }

    const rgs = new Map(codes.data.map((f) => [f.id, f.rgs_code]));
    const rubrieken = computeBtwAangifte(bronnen.facturen, bronnen.bonnen, {
        year: periode.jaar, quarter: periode.kwartaal ?? 1, start_date: start, end_date: eind, deadline: eind, days_until_deadline: 0, is_open: false,
    }, bronnen.kassa);
    const pakket = maakPakket({
        periode,
        org: {
            naam: org.data?.name || 'Onbekende organisatie', boekhouder_naam: org.data?.boekhouder_naam || undefined,
            btw_nummer: instellingen.data?.btw_nummer || undefined, retentie_jaar: Number(org.data?.bonnen_retentie_jaar) || 7,
        },
        bonnen: bonnen.data,
        facturen: bronnen.facturen.map((f) => ({ ...f, rgs_code: rgs.get(Number(f.id)) ?? null })),
        kassa: bronnen.kassa, rubrieken,
        ritten: ritten.data.map(naarRit),
        voorraadwaarde: voorraad.data.reduce((s, v) => s + (Number(v.last_price_eur) || Number(v.purchase_price) || 0) * (Number(v.current_stock) || 0), 0),
        gemaakt_op: new Date().toISOString(),
    });

    const { pdf } = pakket;
    if (!pdf.bonnen.length && !pdf.facturen.length && !pdf.kassa.length) {
        return { ok: false, status: 400, error: `Er is niets te versturen: geen bonnen, facturen of kassaverkoop in ${periode.label}.` };
    }
    const zonder = bonnen.data.filter((b) => !b.rgs_code || ['pending', 'twijfel'].includes(b.ai_classify_status || 'pending')).length;
    if (zonder) {
        return { ok: false, status: 400, error: `${plural(zonder, 'bon heeft', 'bonnen hebben')} nog geen kostensoort, of er is twijfel over. Handel die eerst af.` };
    }
    return {
        ok: true, pakket, bonnen: bonnen.data, kassa: bronnen.kassa, boekhouder_email: org.data?.boekhouder_email || '',
        factuurIds: bronnen.facturen.filter(teltAlsOmzet).map((f) => Number(f.id)),
    };
}

function naarRit(r: Rit): PdfRit {
    const event = Array.isArray(r.event) ? r.event[0] : r.event;
    return {
        datum: r.datum, vertrek: r.vertrek_adres || '', aankomst: r.aankomst_adres || '', doel: r.doel, event_naam: event?.name || null,
        zakelijke_km: Math.max(0, (Number(r.kilometers) || 0) - (Number(r.prive_omleiding_km) || 0)),
        bedrag_eur: bedragAftrekbaar({ kilometers: Number(r.kilometers) || 0, zakelijk: true, priveOmleidingKm: Number(r.prive_omleiding_km) || 0, datum: r.datum }),
    };
}

/** Voor `.match()`: per maand, kwartaal en jaar is er hooguit één vastgelegd pakket. */
export function zelfdePeriode(p: PakketPeriode): Record<string, string | number> {
    return {
        period_type: p.type, period_year: p.jaar,
        ...(p.maand ? { period_month: p.maand } : {}), ...(p.kwartaal ? { period_quarter: p.kwartaal } : {}),
    };
}
