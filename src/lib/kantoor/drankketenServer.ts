/**
 * Drankketen — serverdeel (schaduwmodus).
 *
 * Zoekt drankfacturen die al gelezen zijn (factuur_uitlezing staat er) en
 * nog geen ketting hebben. Per factuur: plan maken met maakPlan en de
 * winkelproducten (bier/wijn), en dat plan opslaan in kantoor_ketens.
 * Verandert verder niets: geen producten, geen kassa, geen site.
 *
 * Het lezen van de factuur zelf gebeurt elders (factuurServer, met cookies);
 * deze stap werkt alleen op wat al gelezen is, dus hij past in een cron.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import { drankLeverancier, maakPlan, type FactuurRegel, type PlanRegel, type WinkelProduct } from './drankketen';
import { isDrankfactuur, type Afzenderregel } from './poortwachter';
import { laadAfzenders, laadModi, startKetting } from './poortwachterServer';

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
    van_naam: string | null;
    van_email: string | null;
    onderwerp: string | null;
    map: string | null;
    heeft_bijlage: boolean | null;
    van_mij: boolean | null;
    factuur_uitlezing: { items_with_suggestions?: FactuurRegel[] } | null;
}

export function telPlan(plan: PlanRegel[]) {
    return {
        nieuw: plan.filter((r) => r.actie === 'nieuw').length,
        bekend: plan.filter((r) => r.actie === 'bekend').length,
        let_op: plan.filter((r) => r.let_op.length > 0).length,
    };
}

export async function draaiDrankketen(sb: SupabaseClient, opties: { dagen?: number } = {}): Promise<KetenUitslag> {
    const dagen = opties.dagen ?? 60;
    const vanaf = new Date(Date.now() - dagen * 86_400_000).toISOString();
    const uit: KetenUitslag = { bekeken: 0, nieuw: 0, mislukt: 0, fouten: [], ketens: [] };

    const { data: mails, error } = await sb
        .from('mail_berichten')
        .select('id, organization_id, van_naam, van_email, onderwerp, map, heeft_bijlage, van_mij, factuur_uitlezing')
        .eq('map', 'facturen')
        .not('factuur_uitlezing', 'is', null)
        .gte('created_at', vanaf)
        .limit(200);
    if (error) throw new Error(`facturen lezen: ${error.message}`);

    /* Welke factuur een drankfactuur is, zegt de Poortwachter: vaste regels plus wat jij koos voor onbekende afzenders. */
    const rijen = ((mails ?? []) as MailRij[]).filter((m) => m.organization_id);
    const afzendersPerOrg = new Map<string, Afzenderregel[]>();
    for (const orgId of new Set(rijen.map((m) => m.organization_id as string))) afzendersPerOrg.set(orgId, await laadAfzenders(sb, orgId));
    const drank = rijen.filter(
        (m) => isDrankfactuur(m, afzendersPerOrg.get(m.organization_id as string)) && (m.factuur_uitlezing?.items_with_suggestions?.length ?? 0) > 0,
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

    const productenPerOrg = new Map<string, WinkelProduct[]>();
    for (const orgId of new Set(open.map((m) => m.organization_id as string))) {
        const { data, error: e3 } = await sb
            .from('winkel_producten')
            .select('id, naam, type')
            .eq('organization_id', orgId)
            .in('type', ['bier', 'wijn']);
        if (e3) throw new Error(`producten lezen: ${e3.message}`);
        productenPerOrg.set(orgId, (data ?? []) as WinkelProduct[]);
    }

    const modi = await laadModi(sb);
    for (const m of open) {
        const leverancier = drankLeverancier(m.van_naam, m.van_email) ?? (m.van_naam || m.van_email || 'Onbekende leverancier');
        const titel = `${leverancier} · ${m.onderwerp ?? 'factuur'}`;
        try {
            const plan = maakPlan(m.factuur_uitlezing!.items_with_suggestions!, productenPerOrg.get(m.organization_id!) ?? []);
            const tel = telPlan(plan);
            /* Poortwachter: on conflict do nothing. Al verwerkt = geen tweede ketting, ook als twee taken tegelijk lopen. */
            const start = await startKetting(sb, {
                organization_id: m.organization_id as string,
                soort: 'drank',
                bron_type: 'mail_berichten',
                bron_id: m.id,
                titel,
                status: tel.nieuw > 0 || tel.let_op > 0 ? 'wacht_op_jou' : 'klaar',
                plan: { leverancier, regels: plan, ...tel },
                akkoord_niveau: 1,
            }, modi);
            if (!start.gestart) continue;
            uit.nieuw++;
            uit.ketens.push({ titel, ...tel });
        } catch (e) {
            uit.mislukt++;
            uit.fouten.push(`${titel}: ${e instanceof Error ? e.message : String(e)}`);
        }
    }
    return uit;
}
