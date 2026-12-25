/**
 * De ophaaltijd van een bestelling zetten of weghalen, nadat hij is ingevoerd.
 *
 * De tijd hoort bij het afhaalmoment (winkel_momenten.van): daar lezen de
 * agenda en de afhaallijst van de kassa hem ook. Staat er maar één bestelling
 * op het moment, dan krijgt dat moment de tijd. Staan er meer op, dan verhuist
 * alleen deze bestelling naar het moment met de nieuwe tijd.
 *
 * Alleen voor bestellingen op maat. Een moment van de website (Kerst-Box,
 * planken) is van alle klanten van die dag; daar blijft dit vanaf.
 */
import 'server-only';
import type { createServiceSupabase } from '@/lib/supabase-server';
import { OP_MAAT_GROEP } from '@/lib/winkel/handmatig';
import { momentVoor } from '@/lib/winkel/momentVoor';
import { hertelEvent, plaatsBestelling } from '@/lib/winkel/plaatsing';
import { dagInWoorden } from '@/lib/winkel/rekenen';
import type { Tenant, WinkelStore } from '@/lib/winkel/store';

type Sb = ReturnType<typeof createServiceSupabase>;

export interface OphaaltijdInvoer { orderId: number; dag: string; /** null = geen tijd bekend. */ tijd: string | null }
export type OphaaltijdUitkomst = { ok: true; letOp: string | null } | { ok: false; fout: string };

interface RegelMetMoment { id: number; moment_id: string | null; event_id: number | null; opgehaald_at: string | null; winkel_momenten: { groep: string; van: string | null } | null }

const klok = (van: string | null | undefined) => van?.slice(0, 5) ?? null;

export async function zetOphaaltijdVan(sb: Sb, store: WinkelStore, tenant: Tenant, { orderId, dag, tijd }: OphaaltijdInvoer): Promise<OphaaltijdUitkomst> {
    const orgId = tenant.orgId;
    const { data: o } = await sb.from('winkel_orders').select('id, token, status, moment_id').eq('id', orderId).eq('organization_id', orgId).maybeSingle();
    if (!o) return { ok: false, fout: 'Bestelling niet gevonden.' };
    if (o.status !== 'betaald') return { ok: false, fout: 'De tijd van deze bestelling staat in de kassa.' };

    const { data, error } = await sb.from('winkel_order_regels').select('id, moment_id, event_id, opgehaald_at, winkel_momenten(groep, van)')
        .eq('order_id', orderId).eq('organization_id', orgId).eq('klaar_op', dag);
    if (error) return { ok: false, fout: error.message };
    const regels = (data ?? []) as unknown as RegelMetMoment[];
    if (regels.length === 0) return { ok: false, fout: 'Op deze dag staat er niets van deze bestelling.' };
    if (regels.some((r) => r.opgehaald_at)) return { ok: false, fout: 'Deze bestelling is al meegegeven.' };
    if (regels.some((r) => r.winkel_momenten?.groep !== OP_MAAT_GROEP)) return { ok: false, fout: 'Deze afhaaldag komt van de website. De tijd staat bij Webshop, Momenten.' };
    if (regels.every((r) => klok(r.winkel_momenten?.van) === tijd)) return { ok: true, letOp: null };

    const oud = [...new Set(regels.map((r) => r.moment_id).filter((id): id is string => Boolean(id)))];
    const { count: anderen, error: telFout } = await sb.from('winkel_order_regels').select('id', { count: 'exact', head: true })
        .in('moment_id', oud).neq('order_id', orderId);
    if (telFout) return { ok: false, fout: telFout.message };
    let zoek = sb.from('winkel_momenten').select('id').eq('organization_id', orgId).eq('groep', OP_MAAT_GROEP).eq('datum', dag);
    zoek = tijd ? zoek.eq('van', `${tijd}:00`) : zoek.is('van', null);
    const { data: bestaat } = await zoek.limit(1).maybeSingle();

    const van = tijd ? `${tijd}:00` : null;
    const tekst = `Afhalen op ${dagInWoorden(dag)}${tijd ? ` om ${tijd}` : ''}`;
    const ids = regels.map((r) => r.id);
    let letOp: string | null = null;

    if (oud.length === 1 && !anderen && !bestaat) {
        const { error: mFout } = await sb.from('winkel_momenten').update({ van, tot: null }).eq('id', oud[0]!).eq('organization_id', orgId);
        if (mFout) return { ok: false, fout: mFout.message };
        const { error: tFout } = await sb.from('winkel_order_regels').update({ afhaalmoment_tekst: tekst }).in('id', ids);
        const { error: eFout } = await sb.from('events').update({ start_time: van, end_time: null }).eq('winkel_moment_id', oud[0]!).eq('organization_id', orgId);
        if (tFout || eFout) letOp = 'De tijd staat erin, maar de agenda bijwerken lukte niet.';
    } else {
        const nieuw = await momentVoor(sb, orgId, OP_MAAT_GROEP, dag, tijd, false);
        if (!nieuw) return { ok: false, fout: 'Het afhaalmoment kon niet worden gemaakt.' };
        const { error: rFout } = await sb.from('winkel_order_regels').update({ moment_id: nieuw, event_id: null, afhaalmoment_tekst: tekst }).in('id', ids).is('opgehaald_at', null);
        if (rFout) return { ok: false, fout: rFout.message };
        if (o.moment_id && oud.includes(o.moment_id as string)) await sb.from('winkel_orders').update({ moment_id: nieuw }).eq('id', orderId);
        /* Een nieuw moment krijgt zijn eigen event; het oude telt opnieuw zonder deze bestelling. */
        const order = await store.vindOrderOpToken(orgId, o.token as string);
        const uit = order ? await plaatsBestelling(store, tenant, order) : null;
        if (!uit || uit.fout) letOp = 'De tijd staat erin, maar de agenda bijwerken lukte niet.';
        for (const id of new Set(regels.map((r) => r.event_id).filter((e): e is number => e != null))) {
            await hertelEvent(store, orgId, id).catch(() => { letOp = 'De tijd staat erin, maar de agenda bijwerken lukte niet.'; });
        }
    }
    /* De afhaallijst van de kassa ververst op updated_at van de order. */
    await sb.from('winkel_orders').update({ updated_at: new Date().toISOString() }).eq('id', orderId);
    return { ok: true, letOp };
}
