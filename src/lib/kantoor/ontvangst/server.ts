/**
 * Inkoop en ontvangst — serverdeel.
 *
 * maakOntvangstConcept: na een gelezen en nagetelde factuur het concept voor
 * het uitpakken klaarzetten (voorraad_invoer + regels, met ketting_id). De
 * voorraad verandert hier niet: aantal blijft leeg.
 *
 * haalOp (Elings-ophaler): titel, foto en artikelnummer per nieuw bier.
 * Nooit de barcode.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import type { FactuurRegel, PlanRegel } from '../drankketen';
import { zoekBijElings } from '../elings';
import { leesCode, matchArtikel, type MatchProduct } from './artikelmatcher';
import { maakUitpaklijst, type Opgehaald } from './uitpaklijst';

type Haal = Parameters<typeof zoekBijElings>[1];

/** Elings-ophaler: alleen voor nieuwe bieren, één verzoek tegelijk. Niet gevonden = leeg, niet gokken. */
export async function haalOpBijElings(plan: PlanRegel[], haal: Haal): Promise<Map<string, Opgehaald>> {
    const uit = new Map<string, Opgehaald>();
    for (const r of plan) {
        if (r.actie !== 'nieuw') continue;
        try {
            const p = await zoekBijElings(r.regel.naam, haal, { inhoudCl: r.regel.inhoudCl ?? undefined });
            if (p) uit.set(r.regel.origineel, { titel: p.titel, fotoUrl: p.fotoUrl, artikelnr: p.artikelnr });
        } catch {
            /* De winkel van Elings even niet bereikbaar: dan blijven titel en foto leeg en staat het op de lijst. */
        }
    }
    return uit;
}

/**
 * Artikelmatcher bovenop het plan: eerst leverancierscode (uit de regel of
 * van Elings), dan naam. Een eerder 'bekend' op naam blijft bekend; een
 * 'nieuw' kan alsnog bekend worden via de code.
 */
export function herMatch(plan: PlanRegel[], producten: MatchProduct[], leverancierId: number | null, opgehaald: Map<string, Opgehaald>): PlanRegel[] {
    return plan.map((r) => {
        if (r.actie === 'overslaan') return r;
        const code = opgehaald.get(r.regel.origineel)?.artikelnr ?? leesCode(r.regel.origineel);
        const m = matchArtikel({ naam: r.regel.naam, code }, producten, leverancierId);
        if (m.product) return { ...r, actie: 'bekend' as const, productId: m.product.id, reden: `staat al in de winkel als ${m.product.naam} (${m.reden})`, ontbreekt: [] };
        return { ...r, actie: 'nieuw' as const, productId: null, reden: m.reden };
    });
}

export interface ConceptInvoer {
    orgId: string;
    ketenId: string;
    leverancier: string;
    leverancierId: number | null;
    factuurDatum: string | null;
    totaalCents: number | null;
    plan: PlanRegel[];
    /** De factuurregels in dezelfde volgorde als het plan (voor statiegeld). */
    items: FactuurRegel[];
    opgehaald: Map<string, Opgehaald>;
}

/** Zet het uitpak-concept klaar. Bestaat het al voor deze ketting, dan gebeurt er niets. */
export async function maakOntvangstConcept(sb: SupabaseClient, c: ConceptInvoer): Promise<{ invoerId: string | null; regels: number; mix: number; let_op: string[] }> {
    const lijst = maakUitpaklijst(c.plan, c.opgehaald, c.items);
    const { data: kop, error } = await sb.from('voorraad_invoer').insert({
        organization_id: c.orgId,
        bron: 'mail',
        status: 'concept',
        leverancier_id: c.leverancierId,
        leverancier_naam: c.leverancier,
        datum: c.factuurDatum,
        totaal_cents: c.totaalCents,
        ketting_id: c.ketenId,
        notitie: 'Agentenkantoor: klaar om uit te pakken. De voorraad verandert pas als je aftikt.',
    }).select('id').single();
    if (error) {
        if (error.code === '23505') return { invoerId: null, regels: 0, mix: lijst.mix, let_op: lijst.let_op };
        throw new Error(`concept maken: ${error.message}`);
    }
    const invoerId = kop.id as string;
    if (lijst.regels.length) {
        const { error: e2 } = await sb.from('voorraad_invoer_regels').insert(
            lijst.regels.map((r) => ({ ...r, organization_id: c.orgId, invoer_id: invoerId })),
        );
        if (e2) {
            await sb.from('voorraad_invoer').delete().eq('id', invoerId);
            throw new Error(`uitpaklijst: ${e2.message}`);
        }
    }
    return { invoerId, regels: lijst.regels.length, mix: lijst.mix, let_op: lijst.let_op };
}
