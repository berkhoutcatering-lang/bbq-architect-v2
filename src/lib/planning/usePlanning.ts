'use client';

/**
 * De rijen achter de kamer Planning, alleen voor de gevraagde dagen. Alleen
 * lezen. Lukt een bron niet, dan staat zijn naam in `mist`: het scherm zegt
 * dat dan, in plaats van te doen alsof er niets gepland is.
 */
import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useOrg } from '@/lib/OrgContext';
import { useBewaard } from '@/lib/useBewaard';
import { alles, type Antwoord } from '@/lib/alles';
import { KANTOORTAKEN, KLUS_KOLOMMEN, type KlusRij } from '@/lib/kantoor/week/week';
import { amsterdamDag, plusDagen, type AfhaalRij } from '@/lib/today/vandaagBlokken';
import { BESTELLINGEN_MIST, GAAT_DOOR, TE_VEEL_MIST, type Bereik, type PlanningRijen } from './planning';
import { VERSTUURD_KOLOMMEN, laadVoorbereiding } from './voorbereiding';

export interface PlanningStand { rijen: PlanningRijen; mist: string[]; bereik: Bereik; /** Een bewaarde stand die eerder ophoudt dan gevraagd. */ gevraagdTot?: string }

/** De bewaarde rijen van gisteren dekken bijna de hele week van vandaag. Een dag die toen niet gelezen is, komt er niet in: die is niet leeg maar onbekend. */
export function pasIn(oud: PlanningStand | undefined, { van, tot }: Bereik): PlanningStand | null {
    if (!oud || oud.bereik.van > van || oud.bereik.tot < van) return null;
    return { ...oud, bereik: { van, tot: oud.bereik.tot < tot ? oud.bereik.tot : tot }, gevraagdTot: tot };
}

/** `beurt` ophogen = meteen opnieuw lezen, na een eigen wijziging. */
export function usePlanning({ van, tot }: Bereik, beurt = 0): PlanningStand | null {
    const { orgId } = useOrg();
    const dagen = Math.round((Date.parse(tot) - Date.parse(van)) / 86_400_000);
    const { begin, vers, mislukt } = useBewaard<PlanningStand>(`planning:${dagen}`);
    const [stand, setStand] = useState<PlanningStand | null>(() => pasIn(begin?.waarde, { van, tot }));

    useEffect(() => {
        if (!orgId || !supabase) return;
        let levend = true;
        const sb = supabase;
        const laad = async () => {
            const [afhaal, klussen, afspraken, notities, vlees, keuken, leveranciers, verstuurd, voorbereiding] = await Promise.all([
                sb.from('winkel_order_regels').select('naam, aantal, klaar_op, opgehaald_at, winkel_orders!inner(id, nummer, contact_naam, status)')
                    .eq('organization_id', orgId).gte('klaar_op', van).lte('klaar_op', tot)
                    .not('winkel_orders.status', 'in', '(geannuleerd,verlopen)').order('klaar_op').limit(5_000),
                /* Afhaalmomenten uit de webshop staan ook als event in de agenda; die komen hierboven al binnen. */
                sb.from('events').select('id, name, date, guests, location, start_time, client_naam, status')
                    .eq('organization_id', orgId).is('winkel_moment_id', null).gte('date', van).lte('date', tot)
                    .or(GAAT_DOOR).order('date').limit(500),
                /* Persoonlijk: de database geeft alleen je eigen afspraken, net als in de agenda. */
                sb.from('agenda_personal').select('id, title, date, start_time').gte('date', van).lte('date', tot).limit(500),
                /* Een dag ruimer: de tijden staan in UTC, de dagen zijn Nederlands (bouwPlanning snijdt het af). */
                sb.from('notities').select('id, tekst, herinner_at').eq('organization_id', orgId).eq('status', 'open')
                    .gte('herinner_at', `${plusDagen(van, -1)}T00:00:00Z`).lte('herinner_at', `${plusDagen(tot, 1)}T23:59:59Z`).limit(200),
                sb.from('speedy_plan').select('datum, stuks, gemaakt').eq('organization_id', orgId).gte('datum', van).lte('datum', tot).gt('stuks', 0).limit(2_000),
                alles<KlusRij>((a, b) => sb.from('prep_tasks').select(KLUS_KOLOMMEN).eq('organization_id', orgId).or(KANTOORTAKEN).order('id').range(a, b) as unknown as Antwoord<KlusRij>),
                sb.from('leveranciers').select('id, naam, order_cutoff, lead_time_days').eq('organization_id', orgId).is('archived_at', null).or('order_cutoff.not.is.null,lead_time_days.not.is.null').limit(200),
                sb.from('concept_inkoop_orders').select(VERSTUURD_KOLOMMEN).eq('organization_id', orgId).eq('status', 'sent').gte('sent_at', `${plusDagen(van, -60)}T00:00:00Z`).limit(500),
                laadVoorbereiding(sb, orgId, { van }),
            ]);
            if (!levend) return;
            /* De database geeft per vraag hooguit duizend regels. */
            const vol = (afhaal.data?.length ?? 0) >= 1_000 ? [TE_VEEL_MIST] : [];
            const bronnen = { [BESTELLINGEN_MIST]: afhaal, klussen, afspraken, notities, 'vlees maken': vlees, keukenklussen: keuken, leveranciers, leveringen: verstuurd, 'de voorbereiding': voorbereiding };
            /* Helemaal geen verbinding: dan blijft de bewaarde stand staan. */
            if (Object.values(bronnen).every((r) => r.error) && mislukt()) return;
            const nieuw: PlanningStand = {
                bereik: { van, tot },
                mist: Object.entries(bronnen).filter(([, r]) => r.error).map(([naam]) => naam).concat(vol),
                rijen: {
                    afhaal: (afhaal.data ?? []) as unknown as AfhaalRij[],
                    afhaalOnbekend: Boolean(afhaal.error) || vol.length > 0,
                    klussen: (klussen.data ?? []) as PlanningRijen['klussen'],
                    afspraken: (afspraken.data ?? []) as PlanningRijen['afspraken'],
                    notities: (notities.data ?? []) as PlanningRijen['notities'],
                    vlees: (vlees.data ?? []) as PlanningRijen['vlees'],
                    keuken: (keuken.data ?? []) as PlanningRijen['keuken'],
                    voorbereiding: voorbereiding.data,
                    bestellen: { vanaf: amsterdamDag(new Date()), leveranciers: leveranciers.data ?? [], verstuurd: (verstuurd.data ?? []) as unknown as NonNullable<PlanningRijen['bestellen']>['verstuurd'] },
                },
            };
            setStand(nieuw);
            vers(nieuw, nieuw.mist.length === 0);
        };
        const ververs = () => { void laad().catch(() => { if (levend) mislukt(); if (levend) setStand((s) => s ?? { bereik: { van, tot }, mist: ['de planning'], rijen: { afhaal: [], klussen: [], afspraken: [], notities: [], vlees: [] } }); }); };
        ververs();
        const t = window.setInterval(ververs, 5 * 60_000);
        window.addEventListener('focus', ververs);
        return () => { levend = false; window.clearInterval(t); window.removeEventListener('focus', ververs); };
    }, [orgId, van, tot, beurt, vers, mislukt]);

    /* Na een andere periode niet even de oude dagen tonen. */
    return stand && stand.bereik.van === van && (stand.gevraagdTot ?? stand.bereik.tot) === tot ? stand : null;
}
