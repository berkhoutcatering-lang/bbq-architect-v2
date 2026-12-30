/**
 * Het nachtrapport: wat het kantoor vannacht voor jou deed, in één regel.
 *
 * Geteld uit wat er echt is vastgelegd voor jouw bedrijf, tussen middernacht en
 * acht uur. Niet uit het logboek van de taken: dat telt alle bedrijven samen.
 * Wat niet te lezen is, staat er niet; er wordt niets geschat.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { formatEur } from '@/lib/format';
import { eurVan, type KostenRij } from '@/lib/onderhoud/kosten';
import { amsterdamDatum, amsterdamIso } from '@/lib/souschef/tijd';

/** null = niet te lezen. */
export interface Nacht { facturen: number | null; mails: number | null; eur: number | null }

const EINDE = '08:00';
/** Meer dan dit in één nacht lezen we niet; dan zeggen we liever niets dan een te laag getal. */
const MAX = 1000;

export async function laadNacht(svc: SupabaseClient, orgId: string, nu: Date, userId?: string): Promise<Nacht> {
    const datum = amsterdamDatum(nu), van = new Date(amsterdamIso(datum, '00:00')).toISOString(), tot = new Date(amsterdamIso(datum, EINDE)).getTime();
    const inNacht = (op: string) => { const t = Date.parse(op); return t >= Date.parse(van) && t < tot; };
    const lees = async <T extends { created_at: string }>(vraag: PromiseLike<{ data: unknown; error: unknown }>, wanneer: (r: T) => string = (r) => r.created_at): Promise<T[] | null> => {
        try {
            const { data, error } = await vraag;
            const rijen = (data ?? []) as T[];
            return error || rijen.length >= MAX ? null : rijen.filter((r) => inNacht(wanneer(r)));
        } catch { return null; }
    };
    const [facturen, mails, kosten] = await Promise.all([
        /* Een factuur kan nachten wachten op zijn beurt: `sinds` is het begin van het lezen. Een kopie nam een eerdere lezing over en telt niet mee. */
        lees<{ created_at: string; plan: { sinds?: string; overgenomen_van?: string } | null }>(svc.from('kantoor_ketens').select('id, created_at, plan').eq('organization_id', orgId).eq('soort', 'levering').eq('bron_type', 'kantoor_post').in('plan->>stap', ['gelezen', 'geplaatst']).gte('updated_at', van).limit(MAX), (k) => k.plan?.sinds ?? k.created_at),
        userId ? lees(svc.from('mail_berichten').select('id, created_at').eq('organization_id', orgId).eq('user_id', userId).eq('van_mij', false).gte('created_at', van).limit(MAX)) : null,
        lees<KostenRij>(svc.from('ai_usage').select('created_at, cost_eur_cents, metadata').eq('organization_id', orgId).gte('created_at', van).limit(MAX)),
    ]);
    return { facturen: facturen?.filter((k) => !k.plan?.overgenomen_van).length ?? null, mails: mails?.length ?? null, eur: kosten?.reduce((s, k) => s + eurVan(k), 0) ?? null };
}

/** "Vannacht: 4 facturen gelezen, 12 mails gesorteerd, € 0,28 aan AI." null als er niets te melden is. */
export function nachtzin(n: Nacht | undefined): string | null {
    if (!n) return null;
    const delen = [
        n.facturen ? `${n.facturen} ${n.facturen === 1 ? 'factuur' : 'facturen'} gelezen` : '',
        n.mails ? `${n.mails} ${n.mails === 1 ? 'mail' : 'mails'} gesorteerd` : '',
    ].filter(Boolean);
    if (!delen.length) return null;
    return `Vannacht: ${[...delen, ...(n.eur && n.eur >= 0.005 ? [`${formatEur(n.eur)} aan AI`] : [])].join(', ')}.`;
}
