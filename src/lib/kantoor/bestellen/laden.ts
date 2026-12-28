/** Server-only: de rijen achter het bestelblad. Alleen lezen; er wordt geen concept-bestelling aangemaakt. */
import type { SupabaseClient } from '@supabase/supabase-js';
import { alles, type Antwoord } from '@/lib/alles';
import { buildBestelvoorstel } from '@/lib/dal/bestelvoorstel';
import { amsterdamDag, amsterdamKlok } from '@/lib/today/vandaagBlokken';
import { bouwBestelblad, watErop, type Bestelblad, type LeverancierRij } from './blad';
import { GEWONE_BESTELLING, isCompleet, laadLeveringen, mailStand, plekVan, winkelproducten } from './klaarzetten';

const DAG_MS = 86_400_000;
interface SentRij { id: string; leverancier_id: number | null; sent_at: string | null; vakje: string | null; send_note: string | null; created_at: string; inkoop_order_lines: { qty_received: unknown; winkel_product_id: string | null; naam: string; qty_ordered: number; unit: string | null }[] }
interface KlaarOrder { id: string; leverancier_id: number | null; vakje: string | null; updated_at: string; send_note: string | null; items: unknown; inkoop_order_lines: { inventory_id: number | null; winkel_product_id: string | null; naam: string; qty_ordered: unknown }[] }

export async function laadBestelblad(sb: SupabaseClient, orgId: string, nu: Date): Promise<Bestelblad> {
    const terug = (dagen: number) => new Date(nu.getTime() - dagen * DAG_MS).toISOString();
    const telWinkel = () => sb.from('winkel_producten').select('id', { count: 'exact', head: true }).eq('organization_id', orgId).eq('actief', true);
    const [keuken, winkel, lev, sent, klaar, gekocht, producten, minimum, { leveringen, gekoppeld }] = await Promise.all([
        buildBestelvoorstel(sb, orgId, 14, { persistConcepts: false, plek: 'keuken' }),
        buildBestelvoorstel(sb, orgId, 14, { persistConcepts: false, plek: 'winkel' }),
        sb.from('leveranciers').select('id, naam, type, email, tel, lead_time_days, order_cutoff, voorkeur_rang').eq('organization_id', orgId).is('archived_at', null).order('naam'),
        /* Ook oude: een vergeten bestelling telt nog mee als onderweg en verdwijnt pas als jij zegt dat hij binnen is. */
        alles<SentRij>((a, b) => sb.from('concept_inkoop_orders').select('id, leverancier_id, sent_at, vakje, send_note, created_at, inkoop_order_lines(qty_received, winkel_product_id, naam, qty_ordered, unit)').eq('organization_id', orgId).eq('status', 'sent').order('sent_at', { ascending: false }).order('id').range(a, b) as unknown as Antwoord<SentRij>),
        sb.from('concept_inkoop_orders').select('id, leverancier_id, vakje, updated_at, send_note, items, inkoop_order_lines!inner(inventory_id, winkel_product_id, naam, qty_ordered)').eq('organization_id', orgId).eq('status', 'concept').or(GEWONE_BESTELLING).order('updated_at', { ascending: false }),
        alles<{ leverancier_id: number }>((a, b) => sb.from('bonnen').select('leverancier_id').eq('organization_id', orgId).not('leverancier_id', 'is', null).gte('created_at', terug(120)).order('id').range(a, b) as unknown as Antwoord<{ leverancier_id: number }>),
        telWinkel(),
        telWinkel().not('drempel', 'is', null),
        laadLeveringen(sb, orgId),
    ]);
    for (const r of [lev, sent, klaar, gekocht, producten, minimum]) if (r.error) throw new Error(r.error.message);
    /* Liever "niet te lezen" dan een lege lijst die op "niets te bestellen" lijkt. */
    if (winkel.winkel_leesfout) throw new Error('de winkelproducten konden niet gelezen worden');
    if (keuken.keuken_leesfout) throw new Error('niet alle gegevens van de keuken konden gelezen worden');
    const vaak = new Map<number, number>();
    for (const b of gekocht.data ?? []) vaak.set(b.leverancier_id, (vaak.get(b.leverancier_id) ?? 0) + 1);
    return bouwBestelblad({
        keuken: keuken.per_leverancier, winkel: winkel.per_leverancier,
        leveranciers: (lev.data ?? []) as LeverancierRij[],
        verstuurd: sent.data.map((o) => ({
            id: o.id, leverancier_id: o.leverancier_id, sent_at: o.sent_at, regels: o.inkoop_order_lines.length, plek: plekVan(o.vakje), notitie: o.send_note, gemaakt: o.created_at, producten: winkelproducten(o.inkoop_order_lines), wat: watErop(o.inkoop_order_lines),
            binnen: o.inkoop_order_lines.filter((l) => Number(l.qty_received ?? 0) > 0).length,
        })),
        klaar: ((klaar.data ?? []) as unknown as KlaarOrder[]).flatMap(({ items, ...o }) => (isCompleet(items, o.inkoop_order_lines)
            ? [{ id: o.id, leverancier_id: o.leverancier_id, plek: plekVan(o.vakje), op: amsterdamDag(new Date(o.updated_at)), versie: o.updated_at, mail: mailStand(o.send_note, nu.getTime()), regels: items.map((i) => ({ naam: i.naam, hoeveel: i.hoeveel })) }] : [])),
        leveringen, gekoppeld, zonderAantal: [...(winkel.winkel_zonder_aantal ?? []), ...(keuken.keuken_zonder_aantal ?? []).map((z) => ({ ...z, plek: 'keuken' as const }))],
        vaak, winkelproducten: producten.count ?? 0, metMinimum: minimum.count ?? 0, ongekoppeld: keuken.blocking.unmatched_count,
        vandaag: amsterdamDag(nu), klok: amsterdamKlok(nu),
    });
}
