'use client';

/**
 * De rijen achter de kamer Planning, alleen voor de gevraagde dagen. Alleen
 * lezen. Lukt een bron niet, dan staat zijn naam in `mist`: het scherm zegt
 * dat dan, in plaats van te doen alsof er niets gepland is.
 */
import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useOrg } from '@/lib/OrgContext';
import { KANTOORTAKEN, KLUS_KOLOMMEN } from '@/lib/kantoor/week/week';
import { amsterdamDag, plusDagen, type AfhaalRij } from '@/lib/today/vandaagBlokken';
import type { Bereik, PlanningRijen } from './planning';

export interface PlanningStand { rijen: PlanningRijen; mist: string[]; bereik: Bereik }

/** `beurt` ophogen = meteen opnieuw lezen, na een eigen wijziging. */
export function usePlanning({ van, tot }: Bereik, beurt = 0): PlanningStand | null {
    const { orgId } = useOrg();
    const [stand, setStand] = useState<PlanningStand | null>(null);

    useEffect(() => {
        if (!orgId || !supabase) return;
        let levend = true;
        const sb = supabase;
        const laad = async () => {
            const [afhaal, klussen, afspraken, notities, vlees, keuken, leveranciers, verstuurd] = await Promise.all([
                sb.from('winkel_order_regels').select('naam, aantal, klaar_op, opgehaald_at, winkel_orders!inner(id, nummer, contact_naam, status)')
                    .eq('organization_id', orgId).gte('klaar_op', van).lte('klaar_op', tot)
                    .not('winkel_orders.status', 'in', '(geannuleerd,verlopen)').order('klaar_op').limit(5_000),
                /* Afhaalmomenten uit de webshop staan ook als event in de agenda; die komen hierboven al binnen. */
                sb.from('events').select('id, name, date, guests, location, start_time, client_naam, status')
                    .eq('organization_id', orgId).is('winkel_moment_id', null).gte('date', van).lte('date', tot)
                    .or('status.is.null,status.not.in.(geannuleerd,cancelled)').order('date').limit(500),
                /* Persoonlijk: de database geeft alleen je eigen afspraken, net als in de agenda. */
                sb.from('agenda_personal').select('id, title, date, start_time').gte('date', van).lte('date', tot).limit(500),
                /* Een dag ruimer: de tijden staan in UTC, de dagen zijn Nederlands (bouwPlanning snijdt het af). */
                sb.from('notities').select('id, tekst, herinner_at').eq('organization_id', orgId).eq('status', 'open')
                    .gte('herinner_at', `${plusDagen(van, -1)}T00:00:00Z`).lte('herinner_at', `${plusDagen(tot, 1)}T23:59:59Z`).limit(200),
                sb.from('speedy_plan').select('datum, stuks, gemaakt').eq('organization_id', orgId).gte('datum', van).lte('datum', tot).gt('stuks', 0).limit(2_000),
                sb.from('prep_tasks').select(KLUS_KOLOMMEN).eq('organization_id', orgId).or(KANTOORTAKEN).order('id', { ascending: false }).limit(1_000),
                sb.from('leveranciers').select('id, naam, order_cutoff, lead_time_days').eq('organization_id', orgId).is('archived_at', null).or('order_cutoff.not.is.null,lead_time_days.not.is.null').limit(200),
                sb.from('concept_inkoop_orders').select('id, leverancier_id, sent_at').eq('organization_id', orgId).eq('status', 'sent').gte('sent_at', `${plusDagen(van, -60)}T00:00:00Z`).limit(500),
            ]);
            if (!levend) return;
            /* De database geeft per vraag hooguit duizend regels. */
            const vol = (afhaal.data?.length ?? 0) >= 1_000 ? ['alle bestellingen (het zijn er te veel)'] : [];
            const bronnen = { bestellingen: afhaal, klussen, afspraken, notities, 'vlees maken': vlees, keukenklussen: keuken, leveranciers, leveringen: verstuurd };
            setStand({
                bereik: { van, tot },
                mist: Object.entries(bronnen).filter(([, r]) => r.error).map(([naam]) => naam).concat(vol),
                rijen: {
                    afhaal: (afhaal.data ?? []) as unknown as AfhaalRij[],
                    klussen: (klussen.data ?? []) as PlanningRijen['klussen'],
                    afspraken: (afspraken.data ?? []) as PlanningRijen['afspraken'],
                    notities: (notities.data ?? []) as PlanningRijen['notities'],
                    vlees: (vlees.data ?? []) as PlanningRijen['vlees'],
                    keuken: (keuken.data ?? []) as PlanningRijen['keuken'],
                    bestellen: { vanaf: amsterdamDag(new Date()), leveranciers: leveranciers.data ?? [], verstuurd: verstuurd.data ?? [] },
                },
            });
        };
        const ververs = () => { void laad().catch(() => { if (levend) setStand((s) => s ?? { bereik: { van, tot }, mist: ['de planning'], rijen: { afhaal: [], klussen: [], afspraken: [], notities: [], vlees: [] } }); }); };
        ververs();
        const t = window.setInterval(ververs, 5 * 60_000);
        window.addEventListener('focus', ververs);
        return () => { levend = false; window.clearInterval(t); window.removeEventListener('focus', ververs); };
    }, [orgId, van, tot, beurt]);

    /* Na een andere periode niet even de oude dagen tonen. */
    return stand && stand.bereik.van === van && stand.bereik.tot === tot ? stand : null;
}
