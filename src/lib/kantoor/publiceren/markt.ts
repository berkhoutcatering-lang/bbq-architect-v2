/** Wat andere winkels voor hetzelfde bier vragen (winkel_prijsbronnen). */
import type { SupabaseClient } from '@supabase/supabase-js';
import { alles } from '@/lib/alles';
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

type Bron = Prijsbron & { url: string; gestopt?: boolean | null };

/** De gelezen winkelprijzen die nog gelden. Een link die jij stopte telt niet mee, ook niet met wat er eerder gelezen is. */
export async function leesBronnen(sb: SupabaseClient, orgId: string, nu: Date, bieren?: string[]): Promise<{ data: Prijsbron[]; error: { message: string } | null }> {
    const vraag = (kolommen: string) => alles<Bron>((a, b) => {
        const q = sb.from('winkel_prijsbronnen').select(kolommen).eq('organization_id', orgId).gte('gezien_op', dagTerug(nu, DAGEN_PRIJS).slice(0, 10));
        return (bieren ? q.in('bier', bieren) : q).order('id').range(a, b) as never;
    });
    let { data, error } = await vraag('bier, winkel, url, prijs_cents, gezien_op, gestopt');
    /* De kolom om een link te stoppen bestaat pas na de databaseaanpassing. */
    if (error?.code === '42703') ({ data, error } = await vraag('bier, winkel, url, prijs_cents, gezien_op'));
    if (error) return { data: [], error };
    const gestopt = new Set(data.filter((r) => r.gestopt).map((r) => `${r.bier}|${r.url}`));
    return { data: data.filter((r) => !gestopt.has(`${r.bier}|${r.url}`)), error: null };
}

/** Wat andere winkels vragen, per kale biernaam: voor de prijs in het schapvoorstel. Mister Hop gaat voor, anders het midden van minstens twee. */
export async function leesMarkt(sb: SupabaseClient, orgId: string, namen: string[], nu = new Date()): Promise<Record<string, number>> {
    const bieren = [...new Set(namen.map(sleutel))];
    if (!bieren.length) return {};
    const { data, error } = await leesBronnen(sb, orgId, nu, bieren.slice(0, 200));
    /* Alleen een hulp: zonder winkelprijs rekent het kantoor zelf. Het schap mag hier niet op vastlopen. */
    if (error) { console.error('[winkelprijzen]', error.message); return {}; }
    return Object.fromEntries(bieren.flatMap((b) => { const p = marktprijs(data.filter((r) => r.bier === b)); return p === null ? [] : [[b, p]]; }));
}
