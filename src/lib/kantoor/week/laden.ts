/** Server-only: alles voor de week klaarzetten. Lezen, en de klussen nog eens vers ophalen vlak voor het bewaren. */
import type { SupabaseClient } from '@supabase/supabase-js';
import { BESTELLING_STATUSSEN } from '@/lib/bestellingen/bestellijst';
import { alles, type Antwoord } from '@/lib/alles';
import type { Bestelblad } from '@/lib/kantoor/bestellen/blad';
import { laadWeekrapport } from '@/lib/kantoor/cijfers/laden';
import type { Weekrapport } from '@/lib/kantoor/cijfers/rapport';
import { laadBestelblad } from '@/lib/kantoor/bestellen/laden';
import { laadVerkoop } from '@/lib/kantoor/bestellen/verkoop';
import { inStukken, laadArtikelStappen, type ArtikelStappen } from '@/lib/keukenplanner/gerechtStappen';
import { GAAT_DOOR } from '@/lib/planning/planning';
import { amsterdamDag, plusDagen } from '@/lib/today/vandaagBlokken';
import {
    KANTOORTAKEN, KLUS_KOLOMMEN, STAPPEN_MIST, WEEKORDER_KOLOMMEN, WEKEN_VOORUIT_DAGEN, allergieVragen, bijnaOp, klusVoorstellen, komendeSleutels, lopendeKlussen, nogVoorbereiden, weekOpdrachten, weekstappen,
    type AllergieVraag, type BijnaOp, type Keukenklus, type KlusRij, type KlusVoorstel, type OpdrachtRij, type PrepTelRij, type Stap, type StapId, type VoorraadRij, type WeekOpdracht, type WeekOrder,
} from './week';

export interface WeekStand {
    vandaag: string;
    voorstellen: KlusVoorstel[]; klussen: Keukenklus[];
    /** Zoveel klussen waren "niet nodig". */
    overgeslagen: number;
    opdrachten: WeekOpdracht[];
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
        alles<WeekOrder>((a, b) => sb.from('winkel_orders').select(WEEKORDER_KOLOMMEN).eq('organization_id', orgId).in('status', [...BESTELLING_STATUSSEN])
            .gte('winkel_order_regels.klaar_op', vandaag).lte('winkel_order_regels.klaar_op', plusDagen(vandaag, WEKEN_VOORUIT_DAGEN)).order('id').range(a, b) as unknown as Antwoord<WeekOrder>),
        alles<KlusRij>((a, b) => sb.from('prep_tasks').select(KLUS_KOLOMMEN).eq('organization_id', orgId).or(KANTOORTAKEN).order('id').range(a, b) as unknown as Antwoord<KlusRij>),
    ]);
    if (o.error) throw new Error(o.error.message);
    if (t.error) throw new Error(t.error.message);
    return { orders: o.data, taken: t.data };
}

/** De stappen bij de gerechten achter deze bestellingen. */
export const laadKlusStappen = (sb: SupabaseClient, orgId: string, orders: readonly WeekOrder[]): Promise<ArtikelStappen> =>
    laadArtikelStappen(sb, orgId, orders.flatMap((o) => o.winkel_order_regels.flatMap((r) => (r.artikel_id ? [r.artikel_id] : []))));

/** De opdrachten van de komende twee weken, met hoeveel voorbereiding er al bij staat. Afhaaldagen van de webshop staan bij de bestellingen. */
export async function laadOpdrachten(sb: SupabaseClient, orgId: string, vandaag: string): Promise<WeekOpdracht[]> {
    const e = await alles<OpdrachtRij>((a, b) => sb.from('events').select('id, name, date, guests').eq('organization_id', orgId).is('winkel_moment_id', null)
        .gte('date', vandaag).lte('date', plusDagen(vandaag, WEKEN_VOORUIT_DAGEN)).or(GAAT_DOOR).order('id').range(a, b) as unknown as Antwoord<OpdrachtRij>);
    if (e.error) throw new Error(e.error.message);
    const taken = await inStukken<PrepTelRij, number>(e.data.map((x) => x.id), (d, a, b) => sb.from('prep_tasks').select('id, event_id, qty_source, status, batch_key').eq('organization_id', orgId).in('event_id', d).order('id').range(a, b) as unknown as Antwoord<PrepTelRij>);
    return weekOpdrachten(e.data, taken);
}

/** Eén bestelling met wat er vanaf vandaag nog van komt; null als hij er niet (meer) is. */
export async function laadWeekOrder(sb: SupabaseClient, orgId: string, orderId: number, vandaag: string): Promise<WeekOrder | null> {
    const { data, error } = await sb.from('winkel_orders').select(WEEKORDER_KOLOMMEN).eq('organization_id', orgId).eq('id', orderId).in('status', [...BESTELLING_STATUSSEN])
        .gte('winkel_order_regels.klaar_op', vandaag).maybeSingle();
    if (error) console.error('[week] bestelling lezen:', error.message);
    return (data as unknown as WeekOrder | null) ?? null;
}

async function laadBijnaOp(sb: SupabaseClient, orgId: string, nu: Date): Promise<BijnaOp[]> {
    type Rijen<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>;
    type Product = { id: string; naam: string; eenheid: string; voorraad: unknown; bestel_handmatig: unknown };
    const [p, verkoop] = await Promise.all([
        alles<Product>((a, b) => sb.from('winkel_producten').select('id, naam, eenheid, voorraad, bestel_handmatig').eq('organization_id', orgId).eq('actief', true).not('voorraad', 'is', null).order('id').range(a, b) as unknown as Rijen<Product>),
        laadVerkoop(sb, orgId, nu),
    ]);
    if (p.error) throw new Error(p.error.message);
    const producten = p.data.map((r) => ({ ...r, voorraad: Number(r.voorraad), bestel_handmatig: r.bestel_handmatig === null ? null : Number(r.bestel_handmatig) })) as VoorraadRij[];
    return bijnaOp(producten, verkoop.afboekingen, verkoop.sinds, nu);
}

export async function laadWeek(sb: SupabaseClient, orgId: string, nu: Date): Promise<WeekStand> {
    const vandaag = amsterdamDag(nu);
    const mist: string[] = [];
    const veilig = <T,>(naam: string, werk: Promise<T>, leeg: T) => werk.catch((e: unknown) => {
        console.error(`[week] ${naam}:`, e instanceof Error ? e.message : e);
        mist.push(naam);
        return leeg;
    });
    const [bron, opdrachten, blad, op, rapport] = await Promise.all([
        veilig('de bestellingen', laadKlussen(sb, orgId, vandaag), { orders: [], taken: [] }),
        veilig('de opdrachten', laadOpdrachten(sb, orgId, vandaag), []),
        veilig<Bestelblad | null>('het bestelvoorstel', laadBestelblad(sb, orgId, nu), null),
        veilig('de winkelvoorraad', laadBijnaOp(sb, orgId, nu), []),
        veilig<Weekrapport | null>('de omzet', laadWeekrapport(sb, orgId, nu), null),
    ]);
    /* Lukt dit niet, dan staan de klussen er nog, maar niet in kleine taken; verdelen kan dan ook niet. */
    const stappen = await veilig(STAPPEN_MIST, laadKlusStappen(sb, orgId, bron.orders), new Map());
    const voorstellen = klusVoorstellen(bron.orders, bron.taken, vandaag, stappen);
    /* Een opgehaalde, geannuleerde of verzette bestelling heeft geen klus meer. */
    const komt = komendeSleutels(bron.orders);
    const klussen = lopendeKlussen(bron.orders, bron.taken);
    const overgeslagen = bron.taken.filter((t) => t.status === 'skipped' && komt.has(t.batch_key ?? '')).length;
    const allergie = allergieVragen(bron.orders, bron.taken, vandaag);
    /* Wat niet te lezen was, is niet "klaar": die stap krijgt geen vinkje. */
    const nietGelezen = new Set<StapId>([
        ...(mist.includes('de bestellingen') ? ['klussen', 'allergie'] as const : []),
        ...(mist.includes('de opdrachten') ? ['opdrachten'] as const : []),
        ...(mist.includes('het bestelvoorstel') ? ['bestellen'] as const : []),
        ...(mist.includes('de winkelvoorraad') ? ['aanvullen'] as const : []),
    ]);
    return {
        vandaag, voorstellen, klussen, overgeslagen, opdrachten, blad, op, allergie, rapport, mist,
        stappen: weekstappen({
            voorstellen: voorstellen.length, verdeeld: klussen.length, teBestellen: blad?.voorstellen.length ?? 0, ongekoppeld: blad?.ongekoppeld ?? 0,
            opdrachten: opdrachten.filter(nogVoorbereiden).length, voorbereid: opdrachten.filter((x) => !nogVoorbereiden(x)).length,
            bijnaOp: op.length, allergie: allergie.filter((a) => !a.gevraagd).length,
        }, nietGelezen),
    };
}
