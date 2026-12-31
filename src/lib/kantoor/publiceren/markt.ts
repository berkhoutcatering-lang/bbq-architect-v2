/** Wat andere winkels voor hetzelfde bier vragen (winkel_prijsbronnen). */
import type { SupabaseClient } from '@supabase/supabase-js';
import { sleutel } from '../drankketen';

/** Zo lang geldt een gevonden winkelprijs. */
export const DAGEN_PRIJS = 30;
export const dagTerug = (nu: Date, n: number) => new Date(nu.getTime() - n * 86_400_000).toISOString();
export interface Prijsbron { bier: string; winkel: string; prijs_cents: number; gezien_op: string }

/** Eén prijs uit wat andere winkels vragen: Mister Hop is de leidraad, anders het midden van minstens twee winkels. */
export function marktprijs(alle: { winkel: string; prijs_cents: number; gezien_op?: string }[]): number | null {
    /* De prijsscanner leest elke week: van elke winkel telt alleen de laatst gelezen prijs. */
    const r = [...new Map([...alle].sort((a, b) => (a.gezien_op ?? '').localeCompare(b.gezien_op ?? '')).map((x) => [x.winkel, x])).values()];
    const hop = r.find((x) => /mister ?hop/i.test(x.winkel))?.prijs_cents;
    if (hop) return hop;
    const s = r.map((x) => x.prijs_cents).sort((a, b) => a - b);
    return s.length < 2 ? null : s.length % 2 ? s[(s.length - 1) / 2] : Math.round((s[s.length / 2 - 1] + s[s.length / 2]) / 2);
}

/** Wat andere winkels vragen, per kale biernaam: voor de prijs in het schapvoorstel. Mister Hop gaat voor, anders het midden van minstens twee. */
export async function leesMarkt(sb: SupabaseClient, orgId: string, namen: string[], nu = new Date()): Promise<Record<string, number>> {
    const bieren = [...new Set(namen.map(sleutel))];
    if (!bieren.length) return {};
    const { data, error } = await sb.from('winkel_prijsbronnen').select('bier, winkel, prijs_cents, gezien_op').eq('organization_id', orgId).in('bier', bieren.slice(0, 200)).gte('gezien_op', dagTerug(nu, DAGEN_PRIJS).slice(0, 10)).limit(1000);
    /* Alleen een hulp: zonder winkelprijs rekent het kantoor zelf. Het schap mag hier niet op vastlopen. */
    if (error) { console.error('[winkelprijzen]', error.message); return {}; }
    return Object.fromEntries(bieren.flatMap((b) => { const p = marktprijs((data ?? []).filter((r) => r.bier === b) as Prijsbron[]); return p === null ? [] : [[b, p]]; }));
}
