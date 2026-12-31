import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';

const WEEK = 7 * 86_400_000;
const boeking = z.object({
    id: z.string().regex(/^[1-9]\d*$/),
    organization_id: z.string(),
    winkel_product_id: z.uuid(),
    hoeveelheid: z.string().regex(/^-\d{1,20}(?:\.\d{1,18})?$/),
    created_at: z.iso.datetime({ offset: true }),
});

/**
 * Alleen een bufferadvies. Bruto afboekingen door kassa en webshop in de
 * laatste 28 × 24 uur, zonder retouren of correcties. Meet vanaf de eerste
 * verkoopboeking per product in dat venster tot nu. Bij minder dan 7 × 24 uur
 * historie ontbreekt het product. Geen extrapolatie uit alleen de openingsdag.
 * Per week naar boven op hele eigen eenheden (gram/stuk). Geen voorraadaftrek.
 * {} betekent geen bruikbare historie, null een onbetrouwbare meting.
 */
export async function laadBuffers(sb: SupabaseClient, orgId: string, nu: Date): Promise<Record<string, number> | null> {
    if (!orgId || !Number.isFinite(+nu)) return null;
    const vanaf = +nu - 4 * WEEK;
    const gezien = new Set<string>();
    const perId = new Map<string, { sinds: number; som: bigint }>();
    let totaal: number | undefined;
    try {
        const signaal = AbortSignal.timeout(6000);
        do {
            const { data, error, count } = await sb.from('winkel_voorraad_mutaties')
                .select('id::text, organization_id, winkel_product_id, hoeveelheid::text, created_at', { count: 'exact' })
                .eq('organization_id', orgId).in('type', ['verkoop_kassa', 'verkoop_online']).lt('hoeveelheid', 0)
                .gte('created_at', new Date(vanaf).toISOString()).lte('created_at', nu.toISOString())
                .order('id').range(gezien.size, gezien.size + 499).abortSignal(signaal);
            if (error || !Array.isArray(data) || count == null || !Number.isSafeInteger(count)
                || (totaal !== undefined && count !== totaal) || gezien.size + data.length > count
                || (count > 0 && !data.length)) return null;
            totaal = count;
            for (const rij of data) {
                const r = boeking.parse(rij);
                const op = Date.parse(r.created_at);
                if (r.organization_id !== orgId || gezien.has(r.id) || !Number.isFinite(op) || op < vanaf || op > +nu) return null;
                gezien.add(r.id);
                // Tel de exacte NUMERIC-waarden op vóór het afronden van de week.
                const [heel, fractie = ''] = r.hoeveelheid.slice(1).split('.');
                const n = BigInt(heel + fractie.padEnd(18, '0'));
                if (!n) return null;
                const id = r.winkel_product_id.toLowerCase();
                const oud = perId.get(id);
                perId.set(id, { sinds: Math.min(op, oud?.sinds ?? op), som: (oud?.som ?? BigInt(0)) + n });
            }
        } while (gezien.size < totaal);

        const advies: Record<string, number> = {};
        for (const [id, r] of perId) {
            const duur = +nu - r.sinds;
            if (duur < WEEK) continue;
            const deler = BigInt(duur) * BigInt('1000000000000000000');
            const aantal = Number((r.som * BigInt(WEEK) + deler - BigInt(1)) / deler);
            if (!Number.isSafeInteger(aantal)) return null;
            advies[id] = aantal;
        }
        return advies;
    } catch {
        return null;
    }
}
