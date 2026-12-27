/**
 * Het allergieslot (fase 0): een bestelling met een allergie of een andere harde regel kan pas klaar
 * als iemand hem heeft nagekeken. Wie en wanneer wordt bewaard in winkel_allergie_controles.
 *
 * Zuiver, op `eisAllergieControle` na (die praat met de database). Software stelt hier niets vast over
 * allergenen: hij laat alleen zien wat er op de bestelling staat en vraagt een mens om te kijken.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { TEKST_LETOP } from '@/lib/today/bestelling-taken';
import { letOpPunten } from '@/lib/winkel/handmatig';
import type { Wensen } from '@/lib/winkel/store';

/** Wat er nagekeken moet worden, of niets. Een vrije tekst over een allergie telt ook mee. */
export function allergiePunten(wensen: Wensen | null, teksten: readonly (string | null | undefined)[]): string[] {
    const punten = letOpPunten(wensen).map((p) => p.replace(/^! /, ''));
    if (wensen?.allergenen.length) return punten;
    const tekst = teksten.find((t) => t && TEKST_LETOP.test(t))?.trim();
    return tekst ? [...punten, `opmerking: ${tekst.slice(0, 200)}`] : punten;
}

/** De tabel bestaat nog niet (migratie 20270103090000): dan wel vragen, niet bewaren. */
const GEEN_TABEL = new Set(['42P01', 'PGRST205']);

export type SlotUitkomst = { ok: true } | { ok: false; reden: 'nakijken'; punten: string[] } | { ok: false; reden: 'fout'; melding: string };

/**
 * Mag deze bestelling klaar? Zonder punten altijd. Met punten alleen als ze in precies deze vorm al
 * zijn nagekeken, of als de medewerker dat nu bevestigt. Verandert de allergie daarna, dan moet er
 * opnieuw gekeken worden.
 */
export async function eisAllergieControle(sb: SupabaseClient, o: { orgId: string; orderId: number; userId: string; naam: string; nagekeken: boolean }): Promise<SlotUitkomst> {
    const { data: order, error } = await sb.from('winkel_orders').select('wensen, opmerking, winkel_order_regels(toelichting)')
        .eq('organization_id', o.orgId).eq('id', o.orderId).maybeSingle();
    if (error || !order) return { ok: false, reden: 'fout', melding: 'De bestelling kon niet gelezen worden. Probeer het nog eens.' };
    const regels = (order.winkel_order_regels ?? []) as { toelichting: string | null }[];
    const punten = allergiePunten(order.wensen as Wensen | null, [order.opmerking as string | null, ...regels.map((r) => r.toelichting)]);
    if (punten.length === 0) return { ok: true };

    const { data: al, error: e } = await sb.from('winkel_allergie_controles').select('punten')
        .eq('organization_id', o.orgId).eq('order_id', o.orderId).order('nagekeken_at', { ascending: false }).limit(1).maybeSingle();
    const geenTabel = !!e && GEEN_TABEL.has(String(e.code));
    if (e && !geenTabel) return { ok: false, reden: 'fout', melding: 'Of de allergie al is nagekeken, is nu niet te lezen. Probeer het nog eens.' };
    if (al && JSON.stringify(al.punten) === JSON.stringify(punten)) return { ok: true };
    if (!o.nagekeken) return { ok: false, reden: 'nakijken', punten };
    if (geenTabel) return { ok: true };

    const { error: ei } = await sb.from('winkel_allergie_controles').insert({
        organization_id: o.orgId, order_id: o.orderId, punten, nagekeken_door: o.userId, nagekeken_naam: o.naam.slice(0, 120),
    });
    return ei ? { ok: false, reden: 'fout', melding: 'Het nakijken kon niet bewaard worden. Probeer het nog eens.' } : { ok: true };
}

export const nakijkTekst = (punten: readonly string[]) => `Eerst nakijken: ${punten.join('; ')}.`;
