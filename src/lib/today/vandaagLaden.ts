/**
 * De vragen achter Vandaag, los van React: dezelfde code voor de browser
 * (useVandaag, elke vijf minuten) en voor de server (page.tsx, bij openen).
 *
 * Bij openen stuurt de server alles in één keer mee met de HTML. Dan staat het
 * scherm er meteen goed, in plaats van eerst "Laden…" en daarna verspringen.
 * Elke bron los: lukt er één niet, dan blijft dat blok leeg in plaats van dat
 * er een verzonnen nul staat.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { isOpenstaand, isVervallen } from '@/lib/factuurStatus';
import { mailTelling, type MailTelling } from './vandaagCijfers';
import { laadSpeedyDag } from '@/lib/speedy/dag';
import type { DagOverzicht } from '@/lib/speedy/rekenen';
import { BRONNEN } from '@/lib/winkel/handmatig';
import { seintjeVenster, type ZelfIngevoerdeRij } from './bestelling-taken';
import type { NotitieRij } from './notitie-taken';
import {
    amsterdamDag, omzetOverzicht, omzetStart, planDagen, plusDagen,
    type AfhaalRij, type KassaBon, type KlusRij, type OmzetOverzicht, type OnlineBetaling, type PlanDag,
} from './vandaagBlokken';

/** Zo ver vooruit kijkt de planning. */
export const PLANNING_DAGEN = 21;

export interface Vandaag {
    geladen: boolean;
    vandaag: string;
    omzet: OmzetOverzicht | null;
    planning: PlanDag[] | null;
    mail: MailTelling | null;
    /** Aantal bonnen in het bonnenkistje dat nog verwerkt moet worden. */
    bonnenOpen: number | null;
    facturen: { open: number; openCents: number; teLaat: number; teLaatCents: number } | null;
    /** Dagplan van het Speedy System (vandaag maken, uit de vriezer voor morgen); null = niets gepland. */
    speedy: DagOverzicht | null;
}

interface FactuurRij { status: string | null; vervaldatum: string | null; items: { qty?: number | null; prijs?: number | null }[] | null }

const factuurCents = (f: FactuurRij) => Math.round((f.items ?? []).reduce((s, it) => s + Number(it.qty ?? 0) * Number(it.prijs ?? 0), 0) * 100);

export const leegVandaag = (nu: Date): Vandaag => ({ geladen: false, vandaag: amsterdamDag(nu), omzet: null, planning: null, mail: null, bonnenOpen: null, facturen: null, speedy: null });

/** De blokken van Vandaag: omzet, planning, mail, bonnen, facturen en Speedy. */
export async function vraagVandaag(sb: SupabaseClient, orgId: string, nu: Date): Promise<Vandaag> {
    const vandaag = amsterdamDag(nu);
    const start = omzetStart(vandaag);
    const tot = plusDagen(vandaag, PLANNING_DAGEN);
    const [bon, online, afhaal, klus, mail, bonnen, fac, speedy] = await Promise.all([
        sb.from('toonbank_bonnen').select('bedrijfsdag, status, soort, omzet_incl_cents')
            .eq('organization_id', orgId).gte('bedrijfsdag', start).lte('bedrijfsdag', vandaag).limit(10_000),
        sb.from('winkel_orders').select('betaald_cents, betaald_at')
            .eq('organization_id', orgId).gt('betaald_cents', 0).gte('betaald_at', `${plusDagen(start, -1)}T00:00:00Z`).limit(5_000),
        sb.from('winkel_order_regels').select('naam, aantal, klaar_op, opgehaald_at, winkel_orders!inner(id, nummer, contact_naam, status)')
            .eq('organization_id', orgId).gte('klaar_op', vandaag).lte('klaar_op', tot)
            .not('winkel_orders.status', 'in', '(geannuleerd,verlopen)').order('klaar_op').limit(2_000),
        /* Afhaalmomenten uit de webshop staan ook als event in de agenda; die komen hierboven al binnen. */
        sb.from('events').select('id, name, date, guests, location, start_time, client_naam, status')
            .eq('organization_id', orgId).is('winkel_moment_id', null).gte('date', vandaag).lte('date', tot)
            .or('status.is.null,status.not.in.(geannuleerd,cancelled)').order('date').limit(200),
        sb.from('mail_berichten').select('map').eq('organization_id', orgId).in('status', ['open', 'bezig']).limit(5_000),
        sb.from('bonnen').select('id', { count: 'exact', head: true }).eq('organization_id', orgId).is('processed_at', null),
        sb.from('facturen').select('status, vervaldatum, items').eq('organization_id', orgId).not('status', 'in', '(betaald,geannuleerd,concept)').limit(1_000),
        laadSpeedyDag(sb, orgId, vandaag, plusDagen(vandaag, 1)).catch(() => null),
    ]);
    const open = fac.error ? null : ((fac.data ?? []) as FactuurRij[]).filter(isOpenstaand);
    const teLaat = open?.filter((f) => isVervallen(f, vandaag)) ?? [];
    return {
        geladen: true,
        vandaag,
        omzet: bon.error ? null : omzetOverzicht((bon.data ?? []) as KassaBon[], online.error ? [] : ((online.data ?? []) as OnlineBetaling[]), vandaag),
        planning: afhaal.error && klus.error ? null : planDagen(
            afhaal.error ? [] : ((afhaal.data ?? []) as unknown as AfhaalRij[]),
            klus.error ? [] : ((klus.data ?? []) as KlusRij[]),
            vandaag,
        ),
        mail: mail.error ? null : mailTelling(mail.data),
        bonnenOpen: bonnen.error ? null : (bonnen.count ?? 0),
        facturen: open ? {
            open: open.length, openCents: open.reduce((s, f) => s + factuurCents(f), 0),
            teLaat: teLaat.length, teLaatCents: teLaat.reduce((s, f) => s + factuurCents(f), 0),
        } : null,
        speedy,
    };
}

/** Open notities (notitie-taken.ts). Ontbreekt de tabel, dan een lege lijst. */
export async function vraagNotities(sb: SupabaseClient, orgId: string): Promise<NotitieRij[]> {
    const { data, error } = await sb.from('notities').select('id, tekst, herinner_at, herinnerd_at, bel_fout')
        .eq('organization_id', orgId).eq('status', 'open')
        .order('herinner_at', { ascending: true, nullsFirst: false }).limit(100);
    return error ? [] : ((data ?? []) as NotitieRij[]);
}

/** Zelf ingevoerde bestellingen in het venster van het seintje (bestelling-taken.ts). */
export async function vraagSeintje(sb: SupabaseClient, nu: Date): Promise<ZelfIngevoerdeRij[]> {
    const { van, tot } = seintjeVenster(nu);
    const { data, error } = await sb.from('winkel_orders')
        .select('id, nummer, contact_naam, bron, wensen, winkel_order_regels!inner(naam, aantal, klaar_op, prijs_volgt)')
        .in('bron', [...BRONNEN]).eq('status', 'betaald')
        .gte('winkel_order_regels.klaar_op', van).lte('winkel_order_regels.klaar_op', tot).limit(200);
    return error ? [] : ((data ?? []) as unknown as ZelfIngevoerdeRij[]);
}

export const WEGZET_KOLOMMEN = 'id, order_id, nummer, naam, afhaalmoment, ophalen_binnen_24u, regels';

/** Wat er in de winkel apart moet (view winkel_wegzet_taken). */
export async function vraagWegzet(sb: SupabaseClient, orgId: string): Promise<{ id: number }[]> {
    const { data, error } = await sb.from('winkel_wegzet_taken').select(WEGZET_KOLOMMEN).eq('organization_id', orgId);
    return error ? [] : ((data ?? []) as unknown as { id: number }[]);
}

/** Alles wat Vandaag bij openen nodig heeft, voor de server. */
export interface VandaagStart {
    /** Het moment waarop de server vroeg (ISO): de browser rekent daar eerst mee, zodat het eerste beeld gelijk is. */
    nu: string;
    vandaag: Vandaag;
    notities: NotitieRij[];
    seintje: ZelfIngevoerdeRij[];
    wegzet: { id: number }[];
}

export async function laadVandaagStart(sb: SupabaseClient, orgId: string, nu: Date): Promise<VandaagStart> {
    const [vandaag, notities, seintje, wegzet] = await Promise.all([
        vraagVandaag(sb, orgId, nu), vraagNotities(sb, orgId), vraagSeintje(sb, nu), vraagWegzet(sb, orgId),
    ]);
    return { nu: nu.toISOString(), vandaag, notities, seintje, wegzet };
}
