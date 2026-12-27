import type { SupabaseClient } from '@supabase/supabase-js';
import { checkAiCap } from '@/lib/aiCostCap';
import { alles } from '@/lib/alles';
import { formatEur } from '@/lib/format';

/** Staat het eigen oordeel van de chef aan? Pas als Mathijs dat besluit. Alles anders dan 'ja' is uit. */
export const chefAan = () => process.env.CHEF_AAN === 'ja' && Boolean(process.env.ANTHROPIC_API_KEY);
/** Eigen maandrem in euro. Een voorstel, geen besluit; aan te passen met CHEF_MAAND_EUR. */
export function maandRem(ruw = process.env.CHEF_MAAND_EUR): number {
    const n = Number((ruw ?? '').replace(',', '.'));
    return ruw?.trim() && Number.isFinite(n) && n >= 0 ? n : 5;
}

/**
 * Mag er nog een aanroep bij? Eerst het plafond van de hele app, dan de eigen rem van de chef.
 * Kan het verbruik niet gelezen worden, dan is het antwoord nee: liever geen antwoord dan ongeteld geld.
 */
export async function chefRem(service: SupabaseClient, orgId: string, eur: number): Promise<string | null> {
    const app = await checkAiCap(orgId, eur);
    if (app.status === 'hard_block') return 'Het AI-budget van deze maand is op. Dit staat al vast:';
    const begin = new Date(); begin.setUTCDate(1); begin.setUTCHours(0, 0, 0, 0);
    const { data, error } = await alles<{ cost_eur_cents: number | string }>((van, tot) => service.from('ai_usage').select('cost_eur_cents').eq('organization_id', orgId).eq('metadata->>klus', 'chef').gte('created_at', begin.toISOString()).order('created_at').order('id').range(van, tot));
    if (error) return 'Het verbruik van deze maand is niet te lezen, dus ik vraag nu niets. Dit staat al vast:';
    // De meter rondt af op hele centen: elke aanroep telt minstens als één, anders tellen de korte controles nooit mee.
    const op = data.reduce((s, r) => s + Math.max(1, Number(r.cost_eur_cents) || 0), 0) / 100, max = maandRem();
    return op + eur > max ? `De chef zit aan zijn maandrem van ${formatEur(max)}. Dit staat al vast:` : null;
}
