/* ═══════════════════════════════════════════════════════════════
   /gerechten/analyse — Server Component shell
   Bucket C P0-2. Vervangt /gerechten/menu-analyse (BCG) en /gerechten/insights
   (Health). View-toggle via ?view=performance|health (default performance).
   Oude URL's → middleware redirect (zie src/middleware.ts).
   ═══════════════════════════════════════════════════════════════ */

import { createServerSupabase } from '@/lib/supabase-server';
import AnalyseClient from './_client';
import type { Gerecht } from '@/types';
import { kostenPerGerecht } from '@/lib/menu/bcgAnalysis';
import { countDishPopularity } from '@/lib/menu/bcgBerekening';
import { laadAnalyse } from '@/lib/menu/laadAnalyse';

export const dynamic = 'force-dynamic';

type View = 'performance' | 'health';

function parseView(raw: string | string[] | undefined): View {
    const v = Array.isArray(raw) ? raw[0] : raw;
    return v === 'health' ? 'health' : 'performance';
}

export default async function AnalysePage({
    searchParams,
}: {
    searchParams: Promise<{ view?: string }>;
}) {
    const params = await searchParams;
    const view = parseView(params.view);

    const supabase = await createServerSupabase();

    const telling = () => supabase.from('components').select('id', { count: 'exact', head: true });
    /* componentenZonderVerlies: componenten die nog op opbrengst 1,000 staan, de standaardwaarde uit de
       migratie. Voor een fles saus klopt dat, voor bavette bijna zeker niet, en zolang het veld leeg blijft
       rekent de hele menukaart alsof er geen snijverlies is. We tellen alleen; wat 100% terecht is, beoordeelt de kok. */
    const [bron, componenten, zonderVerlies] = await Promise.all([laadAnalyse<Gerecht>(supabase, '*'), telling(), telling().eq('yield_factor', 1)]);
    if (bron.fout) return <AnalyseClient initialView={view} fout gerechten={[]} kosten={{}} componentCount={null} />;

    /* Populariteit: hoe vaak een gerecht in een eventmenu of op een offerte staat. Zelfde bron als /marges. */
    const populariteit = Object.fromEntries(bron.gerechten.map((g) => [String(g.id), countDishPopularity(g.naam, g.id as unknown as number, bron.events, bron.offertes)]));

    return <AnalyseClient
            initialView={view}
            gerechten={bron.gerechten}
            kosten={kostenPerGerecht(bron.gerechten, bron.voorraad)}
            componentCount={componenten.error ? null : componenten.count}
            componentenZonderVerlies={zonderVerlies.error ? null : zonderVerlies.count}
            populariteit={populariteit}
        />;
}
