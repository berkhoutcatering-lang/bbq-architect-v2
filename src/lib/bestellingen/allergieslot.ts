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
    /* Elke tekst telt, helemaal, ook als er al een allergie is ingevuld: "tafel 2 is ook allergisch voor sesam". */
    const letOp = [...new Set(teksten.map((t) => t?.trim() ?? '').filter((t) => TEKST_LETOP.test(t)))];
    /* Bij een zelf ingevoerde bestelling staat de toelichting ook al in de opmerking: dan één keer. */
    return [...letOpPunten(wensen).map((p) => p.replace(/^! /, '')), ...letOp.filter((t) => !letOp.some((u) => u !== t && u.includes(t))).map((t) => `opmerking: ${t}`)];
}

interface Regel { id: number; artikel_id: string | null; naam: string; aantal: number; klaar_op: string | null; toelichting: string | null }

/** Wat er op die dag in de doos gaat: hierop is nagekeken. Op regelnummer, dus de volgorde van lezen maakt niet uit. */
const inhoudVan = (dag: string | null, regels: readonly Regel[]) => ({
    dag, regels: regels.filter((r) => r.klaar_op === dag).map((r) => ({ id: r.id, artikel: r.artikel_id, naam: r.naam, aantal: r.aantal, toelichting: r.toelichting })),
});
type Inhoud = ReturnType<typeof inhoudVan>;
/** De database bewaart de velden in een andere volgorde: daarom de waarden in een vaste volgorde. */
const vorm = (punten: unknown, i: Inhoud) => JSON.stringify([punten, i.dag, i.regels.map((r) => [r.id, r.artikel, r.naam, r.aantal, r.toelichting])]);

/** De tabel bestaat nog niet (migratie 20270106100000): dan wel vragen, niet bewaren. */
const GEEN_TABEL = new Set(['42P01', 'PGRST205']);

export type SlotUitkomst = { ok: true } | { ok: false; reden: 'nakijken'; punten: string[] } | { ok: false; reden: 'fout'; melding: string };

/**
 * Mag deze bestelling klaar voor deze dag? Zonder punten altijd. Met punten alleen als precies dit al
 * is nagekeken, of als de medewerker dat nu bevestigt. Een andere dag, een ander aantal, een regel erbij
 * of een andere allergie: dan moet er opnieuw gekeken worden.
 */
export async function eisAllergieControle(sb: SupabaseClient, o: { orgId: string; orderId: number; dag: string | null; userId: string; naam: string; nagekeken: boolean }): Promise<SlotUitkomst> {
    const { data: order, error } = await sb.from('winkel_orders').select('wensen, opmerking, winkel_order_regels(id, artikel_id, naam, aantal, klaar_op, toelichting)')
        .eq('organization_id', o.orgId).eq('id', o.orderId).maybeSingle();
    if (error || !order) return { ok: false, reden: 'fout', melding: 'De bestelling kon niet gelezen worden. Probeer het nog eens.' };
    const regels = [...((order.winkel_order_regels ?? []) as Regel[])].sort((a, b) => a.id - b.id);
    const punten = allergiePunten(order.wensen as Wensen | null, [order.opmerking as string | null, ...regels.map((r) => r.toelichting)]);
    if (punten.length === 0) return { ok: true };

    /* Niet alleen de nieuwste: een bestelling met twee dagen heeft er voor elke dag een. */
    const inhoud = inhoudVan(o.dag, regels), nu = vorm(punten, inhoud);
    const { data: al, error: e } = await sb.from('winkel_allergie_controles').select('punten, inhoud').eq('organization_id', o.orgId).eq('order_id', o.orderId);
    const geenTabel = !!e && GEEN_TABEL.has(String(e.code));
    if (e && !geenTabel) return { ok: false, reden: 'fout', melding: 'Of de allergie al is nagekeken, is nu niet te lezen. Probeer het nog eens.' };
    if ((al ?? []).some((c) => vorm(c.punten, c.inhoud as Inhoud) === nu)) return { ok: true };
    if (!o.nagekeken) return { ok: false, reden: 'nakijken', punten };
    if (geenTabel) return { ok: true };

    const { error: ei } = await sb.from('winkel_allergie_controles').insert({
        organization_id: o.orgId, order_id: o.orderId, punten, inhoud, nagekeken_door: o.userId, nagekeken_naam: o.naam.slice(0, 120),
    });
    return ei ? { ok: false, reden: 'fout', melding: 'Het nakijken kon niet bewaard worden. Probeer het nog eens.' } : { ok: true };
}

export const nakijkTekst = (punten: readonly string[]) => `Eerst nakijken: ${punten.join('; ')}.`;
