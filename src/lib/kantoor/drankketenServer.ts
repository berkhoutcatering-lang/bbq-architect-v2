/**
 * Drankketen — serverdeel (schaduwmodus).
 *
 * Zoekt drankfacturen die al gelezen zijn (factuur_uitlezing staat er) en
 * nog geen ketting hebben. Per factuur: plan maken met maakPlan en de
 * winkelproducten (bier/wijn), en dat plan opslaan in kantoor_ketens.
 * Verandert verder niets: geen producten, geen kassa, geen site.
 *
 * Inkoop en ontvangst (chat 3): eerst telt de software na of de regels het
 * factuurtotaal geven; zo niet, dan stopt de ketting (status fout). Klopt
 * het, dan haalt de Elings-ophaler titel en foto op (geen barcode), matcht
 * de Artikelmatcher op leverancierscode en naam, en komt er een
 * uitpak-concept klaar. De voorraad verandert pas bij het uitpakken.
 *
 * Het lezen van de factuur zelf gebeurt elders (factuurServer, met cookies);
 * deze stap werkt alleen op wat al gelezen is, dus hij past in een cron.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import { drankLeverancier, maakPlan, type FactuurRegel, type PlanRegel } from './drankketen';
import { elingsFetch } from './elings';
import type { MatchProduct } from './ontvangst/artikelmatcher';
import { telNa } from './ontvangst/natelling';
import { haalOpBijElings, herMatch, maakOntvangstConcept } from './ontvangst/server';

export interface KetenUitslag {
    bekeken: number;
    nieuw: number;
    mislukt: number;
    fouten: string[];
    ketens: { titel: string; nieuw: number; bekend: number; let_op: number }[];
}

interface MailRij {
    id: string;
    organization_id: string | null;
    leverancier_id?: number | null;
    factuur_datum?: string | null;
    van_naam: string | null;
    van_email: string | null;
    onderwerp: string | null;
    factuur_uitlezing: {
        items_with_suggestions?: FactuurRegel[];
        bon_preview?: { totaal_bedrag?: number | null; netto_bedrag?: number | null; leverancier_id?: number | null; datum?: string | null } | null;
    } | null;
}

export function telPlan(plan: PlanRegel[]) {
    return {
        nieuw: plan.filter((r) => r.actie === 'nieuw').length,
        bekend: plan.filter((r) => r.actie === 'bekend').length,
        let_op: plan.filter((r) => r.let_op.length > 0).length,
    };
}

type Haal = Parameters<typeof haalOpBijElings>[1];

export async function draaiDrankketen(sb: SupabaseClient, opties: { dagen?: number; haal?: Haal } = {}): Promise<KetenUitslag> {
    const dagen = opties.dagen ?? 60;
    const vanaf = new Date(Date.now() - dagen * 86_400_000).toISOString();
    const uit: KetenUitslag = { bekeken: 0, nieuw: 0, mislukt: 0, fouten: [], ketens: [] };

    const { data: mails, error } = await sb
        .from('mail_berichten')
        .select('id, organization_id, leverancier_id, factuur_datum, van_naam, van_email, onderwerp, factuur_uitlezing')
        .eq('map', 'facturen')
        .not('factuur_uitlezing', 'is', null)
        .gte('created_at', vanaf)
        .limit(200);
    if (error) throw new Error(`facturen lezen: ${error.message}`);

    const drank = ((mails ?? []) as MailRij[]).filter(
        (m) => m.organization_id && drankLeverancier(m.van_naam, m.van_email) && (m.factuur_uitlezing?.items_with_suggestions?.length ?? 0) > 0,
    );
    uit.bekeken = drank.length;
    if (drank.length === 0) return uit;

    const { data: al, error: e2 } = await sb
        .from('kantoor_ketens')
        .select('bron_id')
        .eq('soort', 'drank')
        .eq('bron_type', 'mail_berichten')
        .in('bron_id', drank.map((m) => m.id));
    if (e2) throw new Error(`ketens lezen: ${e2.message}`);
    const gedaan = new Set((al ?? []).map((r) => r.bron_id as string));
    const open = drank.filter((m) => !gedaan.has(m.id));
    if (open.length === 0) return uit;

    const productenPerOrg = new Map<string, MatchProduct[]>();
    for (const orgId of new Set(open.map((m) => m.organization_id as string))) {
        const { data, error: e3 } = await sb
            .from('winkel_producten')
            .select('id, naam, type, leverancier_id, leverancier_code')
            .eq('organization_id', orgId)
            .in('type', ['bier', 'wijn']);
        if (e3) throw new Error(`producten lezen: ${e3.message}`);
        productenPerOrg.set(orgId, (data ?? []) as MatchProduct[]);
    }

    for (const m of open) {
        const leverancier = drankLeverancier(m.van_naam, m.van_email) as string;
        const titel = `${leverancier} · ${m.onderwerp ?? 'factuur'}`;
        try {
            const items = m.factuur_uitlezing!.items_with_suggestions!;
            const kop = m.factuur_uitlezing!.bon_preview ?? null;
            const producten = productenPerOrg.get(m.organization_id!) ?? [];
            const leverancierId = m.leverancier_id ?? kop?.leverancier_id ?? null;

            /* Factuurlezer, stap 2: software telt na. Klopt het niet, dan stopt de ketting hier. */
            const natelling = telNa(items, kop?.totaal_bedrag, kop?.netto_bedrag);
            if (!natelling.ok) {
                const { error: e5 } = await sb.from('kantoor_ketens').insert({
                    organization_id: m.organization_id, soort: 'drank', bron_type: 'mail_berichten', bron_id: m.id, titel,
                    status: 'fout', plan: { leverancier, gestopt: natelling.reden, natelling },
                });
                if (e5) throw new Error(e5.message);
                uit.nieuw++;
                uit.ketens.push({ titel, nieuw: 0, bekend: 0, let_op: 1 });
                continue;
            }

            const eerste = maakPlan(items, producten);
            const opgehaald = leverancier === 'Elings' ? await haalOpBijElings(eerste, opties.haal ?? elingsFetch()) : new Map();
            const plan = herMatch(eerste, producten, leverancierId, opgehaald);
            const tel = telPlan(plan);
            const { data: keten, error: e4 } = await sb.from('kantoor_ketens').insert({
                organization_id: m.organization_id,
                soort: 'drank',
                bron_type: 'mail_berichten',
                bron_id: m.id,
                titel,
                /* Er moet altijd nog uitgepakt worden: dat is een stap van jou. */
                status: 'wacht_op_jou',
                plan: { leverancier, regels: plan, natelling, ...tel },
            }).select('id').single();
            if (e4) throw new Error(e4.message);

            /* Uitpaklijst: het concept voor het uitpakken. Geen voorraad. */
            await maakOntvangstConcept(sb, {
                orgId: m.organization_id!, ketenId: keten.id as string, leverancier, leverancierId,
                factuurDatum: m.factuur_datum ?? kop?.datum ?? null,
                totaalCents: natelling.factuurTotaalCents, plan, items, opgehaald,
            });
            uit.nieuw++;
            uit.ketens.push({ titel, ...tel });
        } catch (e) {
            uit.mislukt++;
            uit.fouten.push(`${titel}: ${e instanceof Error ? e.message : String(e)}`);
        }
    }
    return uit;
}
