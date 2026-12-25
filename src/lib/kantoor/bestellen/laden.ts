/** Server-only: de rijen achter het bestelblad. Alleen lezen; er wordt geen concept-bestelling aangemaakt. */
import type { SupabaseClient } from '@supabase/supabase-js';
import { buildBestelvoorstel } from '@/lib/dal/bestelvoorstel';
import { amsterdamDag, amsterdamKlok } from '@/lib/today/vandaagBlokken';
import { bouwBestelblad, type Bestelblad, type LeverancierRij } from './blad';

const DAG_MS = 86_400_000;

export async function laadBestelblad(sb: SupabaseClient, orgId: string, nu: Date): Promise<Bestelblad> {
    const terug = (dagen: number) => new Date(nu.getTime() - dagen * DAG_MS).toISOString();
    const telWinkel = () => sb.from('winkel_producten').select('id', { count: 'exact', head: true }).eq('organization_id', orgId).eq('actief', true);
    const [keuken, winkel, lev, sent, gekocht, producten, minimum] = await Promise.all([
        buildBestelvoorstel(sb, orgId, 14, { persistConcepts: false, plek: 'keuken' }),
        buildBestelvoorstel(sb, orgId, 14, { persistConcepts: false, plek: 'winkel' }),
        sb.from('leveranciers').select('id, naam, type, email, tel, lead_time_days, order_cutoff, voorkeur_rang').eq('organization_id', orgId).is('archived_at', null).order('naam'),
        sb.from('concept_inkoop_orders').select('id, leverancier_id, sent_at, inkoop_order_lines(count)').eq('organization_id', orgId).eq('status', 'sent').gte('sent_at', terug(30)).order('sent_at', { ascending: false }),
        sb.from('bonnen').select('leverancier_id').eq('organization_id', orgId).not('leverancier_id', 'is', null).gte('created_at', terug(120)).limit(1_000),
        telWinkel(),
        telWinkel().not('drempel', 'is', null),
    ]);
    for (const r of [lev, sent, gekocht, producten, minimum]) if (r.error) throw new Error(r.error.message);
    /* Liever "niet te lezen" dan een lege lijst die op "niets te bestellen" lijkt. */
    if (winkel.winkel_leesfout) throw new Error('de winkelproducten konden niet gelezen worden');
    const vaak = new Map<number, number>();
    for (const b of (gekocht.data ?? []) as { leverancier_id: number }[]) vaak.set(b.leverancier_id, (vaak.get(b.leverancier_id) ?? 0) + 1);
    return bouwBestelblad({
        keuken: keuken.per_leverancier, winkel: winkel.per_leverancier,
        leveranciers: (lev.data ?? []) as LeverancierRij[],
        verstuurd: ((sent.data ?? []) as { id: string; leverancier_id: number | null; sent_at: string | null; inkoop_order_lines: { count: number }[] }[])
            .map((o) => ({ id: o.id, leverancier_id: o.leverancier_id, sent_at: o.sent_at, regels: o.inkoop_order_lines[0]?.count ?? 0 })),
        vaak, winkelproducten: producten.count ?? 0, metMinimum: minimum.count ?? 0, ongekoppeld: keuken.blocking.unmatched_count,
        vandaag: amsterdamDag(nu), klok: amsterdamKlok(nu),
    });
}
