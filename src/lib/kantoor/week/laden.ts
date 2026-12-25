/** Server-only: alles voor de week klaarzetten. Lezen, en de klussen nog eens vers ophalen vlak voor het bewaren. */
import type { SupabaseClient } from '@supabase/supabase-js';
import { BESTELLING_STATUSSEN } from '@/lib/bestellingen/bestellijst';
import { alles } from '@/lib/btwAangifteBronnen';
import type { Bestelblad } from '@/lib/kantoor/bestellen/blad';
import { laadWeekrapport } from '@/lib/kantoor/cijfers/laden';
import type { Weekrapport } from '@/lib/kantoor/cijfers/rapport';
import { laadBestelblad } from '@/lib/kantoor/bestellen/laden';
import { amsterdamDag, plusDagen } from '@/lib/today/vandaagBlokken';
import {
    KANTOORTAKEN, KLUS_KOLOMMEN, VERKOOP_DAGEN, WEEKORDER_KOLOMMEN, WEKEN_VOORUIT_DAGEN, allergieVragen, bijnaOp, klusVoorstellen, komendeSleutels, lopendeKlussen, weekstappen,
    type AfboekingRij, type AllergieVraag, type BijnaOp, type Keukenklus, type KlusRij, type KlusVoorstel, type Stap, type StapId, type VoorraadRij, type WeekOrder,
} from './week';

export interface WeekStand {
    vandaag: string;
    voorstellen: KlusVoorstel[]; klussen: Keukenklus[];
    /** Zoveel klussen waren "niet nodig". */
    overgeslagen: number;
    /** null = dit deel kon niet gelezen worden. */
    blad: Bestelblad | null;
    op: BijnaOp[]; allergie: AllergieVraag[];
    stappen: Stap[];
    /** Hoe de afgelopen week ging; null = niet te lezen. */
    rapport: Weekrapport | null;
    mist: string[];
}

/** De bestellingen van de komende twee weken en de taken die het kantoor al maakte. */
export async function laadKlussen(sb: SupabaseClient, orgId: string, vandaag: string): Promise<{ orders: WeekOrder[]; taken: KlusRij[] }> {
    const [o, t] = await Promise.all([
        sb.from('winkel_orders').select(WEEKORDER_KOLOMMEN).eq('organization_id', orgId).in('status', [...BESTELLING_STATUSSEN])
            .gte('winkel_order_regels.klaar_op', vandaag).lte('winkel_order_regels.klaar_op', plusDagen(vandaag, WEKEN_VOORUIT_DAGEN)).limit(1_000),
        sb.from('prep_tasks').select(KLUS_KOLOMMEN).eq('organization_id', orgId).or(KANTOORTAKEN).order('id', { ascending: false }).limit(1_000),
    ]);
    if (o.error) throw new Error(o.error.message);
    if (t.error) throw new Error(t.error.message);
    return { orders: (o.data ?? []) as unknown as WeekOrder[], taken: (t.data ?? []) as KlusRij[] };
}

/** Eén bestelling met wat er vanaf vandaag nog van komt; null als hij er niet (meer) is. */
export async function laadWeekOrder(sb: SupabaseClient, orgId: string, orderId: number, vandaag: string): Promise<WeekOrder | null> {
    const { data, error } = await sb.from('winkel_orders').select(WEEKORDER_KOLOMMEN).eq('organization_id', orgId).eq('id', orderId).in('status', [...BESTELLING_STATUSSEN])
        .gte('winkel_order_regels.klaar_op', vandaag).maybeSingle();
    if (error) console.error('[week] bestelling lezen:', error.message);
    return (data as unknown as WeekOrder | null) ?? null;
}

async function laadBijnaOp(sb: SupabaseClient, orgId: string, nu: Date): Promise<BijnaOp[]> {
    const vanaf = new Date(nu.getTime() - VERKOOP_DAGEN * 86_400_000).toISOString();
    const mutaties = () => sb.from('winkel_voorraad_mutaties');
    type Rijen<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>;
    type Product = { id: string; naam: string; eenheid: string; voorraad: unknown; bestel_handmatig: unknown };
    type Mutatie = { winkel_product_id: string; hoeveelheid: unknown };
    /* Alle bladzijden: in een drukke maand zijn er meer dan duizend verkopen, en wie er dan een deel mist, ziet te weinig opraken. */
    const [p, m, eerste] = await Promise.all([
        alles<Product>((a, b) => sb.from('winkel_producten').select('id, naam, eenheid, voorraad, bestel_handmatig').eq('organization_id', orgId).eq('actief', true).not('voorraad', 'is', null).order('id').range(a, b) as unknown as Rijen<Product>),
        alles<Mutatie>((a, b) => mutaties().select('winkel_product_id, hoeveelheid').eq('organization_id', orgId).in('type', ['verkoop_kassa', 'verkoop_online']).gte('created_at', vanaf).order('id').range(a, b) as unknown as Rijen<Mutatie>),
        mutaties().select('created_at').eq('organization_id', orgId).order('created_at').limit(1).maybeSingle(),
    ]);
    for (const r of [p, m, eerste]) if (r.error) throw new Error(r.error.message);
    const producten = p.data.map((r) => ({ ...r, voorraad: Number(r.voorraad), bestel_handmatig: r.bestel_handmatig === null ? null : Number(r.bestel_handmatig) })) as VoorraadRij[];
    const weg: AfboekingRij[] = m.data.map((r) => ({ winkel_product_id: r.winkel_product_id, hoeveelheid: Number(r.hoeveelheid) }));
    const sinds = eerste.data?.created_at as string | undefined;
    return bijnaOp(producten, weg, sinds ? amsterdamDag(new Date(sinds)) : null, nu);
}

export async function laadWeek(sb: SupabaseClient, orgId: string, nu: Date): Promise<WeekStand> {
    const vandaag = amsterdamDag(nu);
    const mist: string[] = [];
    const veilig = <T,>(naam: string, werk: Promise<T>, leeg: T) => werk.catch((e: unknown) => {
        console.error(`[week] ${naam}:`, e instanceof Error ? e.message : e);
        mist.push(naam);
        return leeg;
    });
    const [bron, blad, op, rapport] = await Promise.all([
        veilig('de bestellingen', laadKlussen(sb, orgId, vandaag), { orders: [], taken: [] }),
        veilig<Bestelblad | null>('het bestelvoorstel', laadBestelblad(sb, orgId, nu), null),
        veilig('de winkelvoorraad', laadBijnaOp(sb, orgId, nu), []),
        veilig<Weekrapport | null>('de omzet', laadWeekrapport(sb, orgId, nu), null),
    ]);
    const voorstellen = klusVoorstellen(bron.orders, bron.taken, vandaag);
    /* Een opgehaalde, geannuleerde of verzette bestelling heeft geen klus meer. */
    const komt = komendeSleutels(bron.orders);
    const klussen = lopendeKlussen(bron.orders, bron.taken);
    const overgeslagen = bron.taken.filter((t) => t.status === 'skipped' && komt.has(t.batch_key ?? '')).length;
    const allergie = allergieVragen(bron.orders, bron.taken, vandaag);
    /* Wat niet te lezen was, is niet "klaar": die stap krijgt geen vinkje. */
    const nietGelezen = new Set<StapId>([
        ...(mist.includes('de bestellingen') ? ['klussen', 'allergie'] as const : []),
        ...(mist.includes('het bestelvoorstel') ? ['bestellen'] as const : []),
        ...(mist.includes('de winkelvoorraad') ? ['aanvullen'] as const : []),
    ]);
    return {
        vandaag, voorstellen, klussen, overgeslagen, blad, op, allergie, rapport, mist,
        stappen: weekstappen({
            voorstellen: voorstellen.length, verdeeld: klussen.length, teBestellen: blad?.voorstellen.length ?? 0, ongekoppeld: blad?.ongekoppeld ?? 0,
            bijnaOp: op.length, allergie: allergie.filter((a) => !a.gevraagd).length,
        }, nietGelezen),
    };
}
