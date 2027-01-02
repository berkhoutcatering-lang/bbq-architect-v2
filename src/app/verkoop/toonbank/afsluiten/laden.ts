import type { SupabaseClient } from '@supabase/supabase-js';
import { alles, type Antwoord } from '@/lib/alles';
import { nogAfTeSluiten, SLUIT_KOLOMMEN, type AfTeSluiten, type SluitOrderRij } from '@/lib/winkel/nogAfTeSluiten';

export interface Gekoppeld { id: number; nummer: string; naam: string; cents: number; bon: { nummer: string; dag: string; natellen: string[] } }
/** null = het lezen lukte niet. Dan nooit "alles is afgesloten" tonen. */
export interface SluitStand { open: AfTeSluiten[] | null; gekoppeld: Gekoppeld[] | null }

type KoppelRij = { order_id: number; bedrag_cents: number; na_te_tellen: string[]; winkel_orders: { nummer: string; contact_naam: string | null }; toonbank_bonnen: { bonnummer: string; bedrijfsdag: string } };
const geenTabel = (code?: string) => code === '42P01' || code === 'PGRST205';

export async function laadAfTeSluiten(db: SupabaseClient, org: string, vandaag: string): Promise<SluitStand> {
    const [orders, koppels] = await Promise.all([
        alles<SluitOrderRij>((van, tot) => db.from('winkel_orders').select(SLUIT_KOLOMMEN)
            .eq('organization_id', org).eq('status', 'betaald').eq('leverwijze', 'afhalen')
            .is('refund_status', null).is('rest_betaald_at', null).order('id').range(van, tot) as unknown as Antwoord<SluitOrderRij>),
        db.from('winkel_bon_koppelingen').select('order_id, bedrag_cents, na_te_tellen, winkel_orders(nummer, contact_naam), toonbank_bonnen(bonnummer, bedrijfsdag)')
            .eq('organization_id', org).is('ongedaan_at', null).order('gekoppeld_at', { ascending: false }).limit(50),
    ]);
    return {
        open: orders.error ? null : nogAfTeSluiten(orders.data, vandaag),
        gekoppeld: koppels.error ? (geenTabel(koppels.error.code) ? [] : null) : (koppels.data as unknown as KoppelRij[]).map((k) => ({
            id: k.order_id, nummer: k.winkel_orders.nummer, naam: k.winkel_orders.contact_naam?.trim() || k.winkel_orders.nummer, cents: k.bedrag_cents,
            bon: { nummer: k.toonbank_bonnen.bonnummer, dag: k.toonbank_bonnen.bedrijfsdag, natellen: k.na_te_tellen },
        })),
    };
}
