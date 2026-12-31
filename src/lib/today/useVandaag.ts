'use client';

/**
 * De gegevens van Vandaag, in één ronde van kleine, gerichte vragen.
 *
 * Vandaag vroeg eerst 21 hele tabellen op (alle offertes, gerechten, voorraad,
 * klanten…) om er een handvol regels uit te halen. Nu vraagt het scherm alleen
 * wat het toont: de kassabonnen van deze maand, wat er de komende weken wordt
 * afgehaald, de klussen, de open mail en de facturen die nog openstaan.
 *
 * Elke bron los: lukt er één niet, dan blijft dat blok leeg in plaats van dat
 * er een verzonnen nul staat.
 */
import { alles, type Antwoord } from '@/lib/alles';
import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useOrg } from '@/lib/OrgContext';
import { useBewaard } from '@/lib/useBewaard';
import { isOpenstaand, isVervallen } from '@/lib/factuurStatus';
import { mailTelling, type MailTelling } from './vandaagCijfers';
import { laadSpeedyDag } from '@/lib/speedy/dag';
import type { DagOverzicht } from '@/lib/speedy/rekenen';
import { laadOpenKassadag, type OpenKassadag } from '@/lib/toonbank/verkoopdag';
import { BON_STAND_KOLOMMEN, telBonnenOpen, type BonStand } from './bonnenOpen';
import {
    KASSABON_KOLOMMEN, ONLINE_KOLOMMEN, amsterdamDag, kassabonVanaf, omzetOverzicht, omzetStart, onlineVanaf, planDagen, plusDagen,
    type AfhaalRij, type KassaBon, type KlusRij, type OmzetOverzicht, type OnlineBetaling, type PlanDag,
} from './vandaagBlokken';

/** Zo ver vooruit kijkt de planning. */
export const PLANNING_DAGEN = 21;

export interface Vandaag {
    geladen: boolean;
    vandaag: string;
    omzet: OmzetOverzicht | null;
    /** Staat er nog een kassadag van eerder open? Zonder veld: niet gelezen. */
    openKassadag?: OpenKassadag | null;
    planning: PlanDag[] | null;
    mail: MailTelling | null;
    /** Aantal bonnen dat nog nagekeken moet worden, geteld zoals het nakijkscherm van de boekhouding. */
    bonnenOpen: number | null;
    facturen: { open: number; openCents: number; teLaat: number; teLaatCents: number } | null;
    /** Dagplan van het Speedy System (vandaag maken, uit de vriezer voor morgen); null = niets gepland. */
    speedy: DagOverzicht | null;
}

interface FactuurRij { status: string | null; vervaldatum: string | null; items: { qty?: number | null; prijs?: number | null }[] | null }

const factuurCents = (f: FactuurRij) => Math.round((f.items ?? []).reduce((s, it) => s + Number(it.qty ?? 0) * Number(it.prijs ?? 0), 0) * 100);

/** Een bewaarde stand van een andere dag: omzet, planning en vlees horen bij die dag en vallen weg. */
export function opVandaag(oud: Vandaag, vandaag: string): Vandaag {
    return oud.vandaag === vandaag ? oud : { ...oud, vandaag, omzet: null, openKassadag: undefined, planning: null, speedy: null };
}

export function useVandaag(): Vandaag & { verversen: () => void } {
    const { orgId } = useOrg();
    const { begin, vers, mislukt } = useBewaard<Vandaag>('vandaag');
    const [v, setV] = useState<Vandaag>(() => {
        const vandaag = amsterdamDag(new Date());
        return begin ? opVandaag(begin.waarde, vandaag) : { geladen: false, vandaag, omzet: null, planning: null, mail: null, bonnenOpen: null, facturen: null, speedy: null };
    });

    const laad = useCallback(() => {
        if (!orgId || !supabase) return;
        const sb = supabase;
        const nu = new Date(), vandaag = amsterdamDag(nu);
        const start = omzetStart(vandaag);
        const tot = plusDagen(vandaag, PLANNING_DAGEN);
        void Promise.all([
            alles<KassaBon>((a, b) => sb.from('toonbank_bonnen').select(KASSABON_KOLOMMEN)
                .eq('organization_id', orgId).or(kassabonVanaf(start)).lte('bedrijfsdag', vandaag).order('id').range(a, b)),
            alles<OnlineBetaling>((a, b) => sb.from('winkel_orders').select(ONLINE_KOLOMMEN)
                .eq('organization_id', orgId).or(onlineVanaf(`${plusDagen(start, -1)}T00:00:00Z`)).order('id').range(a, b) as unknown as Antwoord<OnlineBetaling>),
            sb.from('winkel_order_regels').select('naam, aantal, klaar_op, opgehaald_at, winkel_orders!inner(id, nummer, contact_naam, status)')
                .eq('organization_id', orgId).gte('klaar_op', vandaag).lte('klaar_op', tot)
                .not('winkel_orders.status', 'in', '(geannuleerd,verlopen)').order('klaar_op').limit(2_000),
            /* Afhaalmomenten uit de webshop staan ook als event in de agenda; die komen hierboven al binnen. */
            sb.from('events').select('id, name, date, guests, location, start_time, client_naam, status')
                .eq('organization_id', orgId).is('winkel_moment_id', null).gte('date', vandaag).lte('date', tot)
                .or('status.is.null,status.not.in.(geannuleerd,cancelled)').order('date').limit(200),
            alles<{ map: string | null }>((a, b) => sb.from('mail_berichten').select('map').eq('organization_id', orgId).in('status', ['open', 'bezig']).order('id').range(a, b)),
            alles<BonStand>((a, b) => sb.from('bonnen').select(BON_STAND_KOLOMMEN).eq('organization_id', orgId).order('id').range(a, b)),
            sb.from('facturen').select('status, vervaldatum, items').eq('organization_id', orgId).not('status', 'in', '(betaald,geannuleerd,concept)').limit(1_000),
            laadSpeedyDag(sb, orgId, vandaag, plusDagen(vandaag, 1)).catch(() => null),
            laadOpenKassadag(sb, orgId, nu).catch(() => undefined),
        ]).then(([bon, online, afhaal, klus, mail, bonnen, fac, speedy, openKassadag]) => {
            /* Helemaal geen verbinding: dan blijft de bewaarde stand staan. */
            if (bon.error && afhaal.error && mail.error && fac.error && mislukt()) return;
            const open = fac.error ? null : ((fac.data ?? []) as FactuurRij[]).filter(isOpenstaand);
            const teLaat = open?.filter((f) => isVervallen(f, vandaag)) ?? [];
            const nieuw: Vandaag = {
                geladen: true,
                vandaag,
                /* Liever geen bedrag dan een bedrag zonder de webshop. */
                omzet: bon.error || online.error ? null : omzetOverzicht(bon.data, online.data, vandaag),
                openKassadag,
                planning: afhaal.error && klus.error ? null : planDagen(
                    afhaal.error ? [] : ((afhaal.data ?? []) as unknown as AfhaalRij[]),
                    klus.error ? [] : ((klus.data ?? []) as KlusRij[]),
                    vandaag,
                ),
                mail: mail.error ? null : mailTelling(mail.data),
                bonnenOpen: bonnen.error ? null : telBonnenOpen(bonnen.data),
                facturen: open ? {
                    open: open.length, openCents: open.reduce((s, f) => s + factuurCents(f), 0),
                    teLaat: teLaat.length, teLaatCents: teLaat.reduce((s, f) => s + factuurCents(f), 0),
                } : null,
                speedy,
            };
            setV(nieuw);
            vers(nieuw, ![bon, online, afhaal, klus, mail, bonnen, fac].some((r) => r.error));
        }, () => { mislukt(); setV((oud) => ({ ...oud, geladen: true })); });
    }, [orgId, vers, mislukt]);

    /* Bij openen, elke vijf minuten en bij terugkomen in het venster: de kassa loopt de hele dag door. */
    useEffect(() => {
        laad();
        const t = window.setInterval(laad, 5 * 60_000);
        window.addEventListener('focus', laad);
        return () => { window.clearInterval(t); window.removeEventListener('focus', laad); };
    }, [laad]);

    return { ...v, verversen: laad };
}
