/**
 * Per bedrijf het overzicht van vandaag maken en bewaren. Eén AI-aanroep per bedrijf per ochtend, nooit
 * een tweede: mislukt hij, dan staat de reden in het logboek en komt hij morgen weer.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { BtwStand } from '@/lib/kantoor/cijfers/btw';
import { amsterdamDag } from '@/lib/today/vandaagBlokken';
import { keurZin, overzichtKnoppen } from './overzicht';

/** De abonnementen waar het overzicht bij hoort; de database kent starter, professional en enterprise. */
const MET_OVERZICHT = ['professional', 'enterprise'];

export interface OverzichtHulp {
    /** `mist` = wat er niet te lezen was. */
    feiten(orgId: string): Promise<{ feiten: string[]; btw: BtwStand | null; mist: string[] }>;
    /** null = er mag betaald gevraagd worden, anders waarom niet. */
    magLezen(orgId: string): Promise<string | null>;
    schrijf(orgId: string, feiten: readonly string[]): Promise<string>;
}
/** `stil` = er was niets te melden. */
export interface OverzichtUit { gemaakt: number; stil: number; mislukt: number; fouten: string[] }

export async function maakOverzichten(sb: SupabaseClient, hulp: OverzichtHulp, nu: Date): Promise<OverzichtUit> {
    const uit: OverzichtUit = { gemaakt: 0, stil: 0, mislukt: 0, fouten: [] };
    const mis = (reden: string) => { uit.mislukt++; uit.fouten.push(reden); };
    const { data: orgs, error } = await sb.from('organizations').select('id').in('plan', MET_OVERZICHT);
    if (error) throw new Error(`Bedrijven lezen: ${error.message}`);
    if (!orgs?.length) { mis('geen bedrijf gevonden om een overzicht voor te maken'); return uit; }

    for (const { id } of orgs as { id: string }[]) {
        try {
            const { feiten, btw, mist } = await hulp.feiten(id);
            if (mist.length) { mis(`niet te lezen: ${mist.join(', ')}`); continue; }
            if (!feiten.length) { uit.stil++; continue; }
            const stop = await hulp.magLezen(id);
            if (stop) { mis(stop); continue; }
            const zin = (await hulp.schrijf(id, feiten)).trim();
            const fout = keurZin(zin, feiten);
            if (fout) { mis(fout); continue; }
            const op = await sb.from('finance_copilot_daily_summary').upsert({
                organization_id: id, date: amsterdamDag(nu), summary_md: zin, chips_json: overzichtKnoppen(btw), generated_at: nu.toISOString(),
            }, { onConflict: 'organization_id,date' });
            if (op.error) { mis(`bewaren: ${op.error.message}`); continue; }
            uit.gemaakt++;
        } catch (e) {
            console.error('[financien-summary]', id, e instanceof Error ? e.message : e);
            mis(e instanceof Error ? e.message : 'onbekende fout');
        }
    }
    return uit;
}
