import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';

const bonregel = z.object({
    id: z.string().regex(/^[1-9]\d*$/),
    organization_id: z.string(),
    aantal: z.int(),
    bedrag_cents: z.int(),
    onderdelen: z.unknown(),
    toonbank_bonnen: z.object({
        organization_id: z.string(), soort: z.enum(['verkoop', 'tegenbon']),
    }),
});
const onderdeel = z.object({
    product_id: z.uuid(), hoeveelheid: z.number().positive(), eenheid: z.enum(['stuk', 'gram']),
});

/**
 * Server, met de gebruikerssessie. Netto losse kassa-eenheden per product in de
 * laatste 28 × 24 uur. Een sticker of meerstuksverpakking telt als één verkoop-
 * eenheid, geen grammen of omzet. Tegenbonnen tellen negatief, ook zonder
 * fysieke retour. Niet gebruiken om voorraad te boeken of vraag te garanderen.
 *
 * Alleen betaalde catalogus- en stickerregels uit het winkelkanaal. Geen
 * events, open bedragen, orderbetalingen, prijscodes zonder koppeling of
 * meerledige pakketten. Nog niet gesynchroniseerde bonnen ontbreken.
 * {} betekent geen passende regels. null betekent geen betrouwbare meting.
 * Koppel het resultaat op de server uitsluitend aan de eigen productlijst.
 */
export async function laadKassaverkoop(sb: SupabaseClient, orgId: string, nu: Date): Promise<Record<string, number> | null> {
    if (!orgId || !Number.isFinite(+nu)) return null;
    const perId = new Map<string, number>();
    const gezien = new Set<string>();
    let totaal: number | undefined;
    try {
        const vanaf = new Date(+nu - 28 * 86_400_000).toISOString();
        const signaal = AbortSignal.timeout(6000);
        do {
            const { data, error, count } = await sb.from('toonbank_bon_regels')
                .select('id::text, organization_id, aantal, bedrag_cents, onderdelen, toonbank_bonnen!inner(organization_id, soort)', { count: 'exact' })
                .eq('organization_id', orgId).eq('toonbank_bonnen.organization_id', orgId)
                .eq('soort', 'verkoop').in('prijs_bron', ['catalogus', 'sticker']).neq('bedrag_cents', 0)
                .eq('toonbank_bonnen.status', 'afgerond').eq('toonbank_bonnen.kanaal', 'winkel')
                .gt('toonbank_bonnen.gebeurd_at', vanaf).lte('toonbank_bonnen.gebeurd_at', nu.toISOString())
                .order('id').range(gezien.size, gezien.size + 499).abortSignal(signaal);
            if (error || !Array.isArray(data) || count == null || !Number.isSafeInteger(count)
                || (totaal !== undefined && count !== totaal) || gezien.size + data.length > count
                || (count > 0 && !data.length)) return null;
            totaal = count;

            for (const rij of data) {
                const r = bonregel.parse(rij);
                const bon = r.toonbank_bonnen;
                if (r.organization_id !== orgId || bon.organization_id !== orgId || gezien.has(r.id)) return null;
                gezien.add(r.id);
                if (r.onderdelen == null || (Array.isArray(r.onderdelen) && !r.onderdelen.length)) continue;
                if (!Array.isArray(r.onderdelen)) return null;
                if (r.onderdelen.length !== 1) continue;
                const id = onderdeel.parse(r.onderdelen[0]).product_id.toLowerCase();
                const teken = bon.soort === 'tegenbon' ? -1 : 1;
                if (Math.sign(r.aantal) !== teken || Math.sign(r.bedrag_cents) !== teken) return null;
                const netto = (perId.get(id) ?? 0) + r.aantal;
                if (!Number.isSafeInteger(netto)) return null;
                perId.set(id, netto);
            }
        } while (gezien.size < totaal);
        return Object.fromEntries(perId);
    } catch {
        // Een fout in de kassatrend mag het samenstellen van pakketten niet blokkeren.
        return null;
    }
}
