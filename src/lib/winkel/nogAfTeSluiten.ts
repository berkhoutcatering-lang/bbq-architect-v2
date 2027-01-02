/**
 * Afhaalbestellingen waarvan de dag voorbij is en waar nog geld openstaat.
 * Meestal zijn ze aan de kassa los aangeslagen, zonder de bestelling erbij.
 * Puur: de rijen en de dag van vandaag komen van buiten.
 */
export interface SluitOrderRij {
    id: number; nummer: string; contact_naam: string | null; betaalwijze: string; betaalmethode: string | null;
    totaal_cents: number; rest_cents: number; betaald_cents: number | null;
    winkel_order_regels: { naam: string; aantal: number; klaar_op: string | null; prijs_volgt: boolean | null }[];
}
export const SLUIT_KOLOMMEN = 'id, nummer, contact_naam, betaalwijze, betaalmethode, totaal_cents, rest_cents, betaald_cents, winkel_order_regels(naam, aantal, klaar_op, prijs_volgt)';

export interface AfTeSluiten {
    id: number; nummer: string; naam: string; dag: string; wat: string; openCents: number;
    /** koppelen: kan met een kassabon. prijs: eerst de prijs invullen. deels: al iets vooruit betaald. */
    stand: 'koppelen' | 'prijs' | 'deels';
}

/** Oudste dag eerst. Een bestelling met nog een dag die komt (of zonder dag) hoort hier niet. */
export function nogAfTeSluiten(orders: readonly SluitOrderRij[], vandaag: string): AfTeSluiten[] {
    return orders.flatMap((o): AfTeSluiten[] => {
        const regels = o.winkel_order_regels, prijs = regels.some((r) => r.prijs_volgt);
        if (o.betaalmethode === 'buiten_kassa' || !(o.rest_cents > 0 || prijs)) return [];
        if (!regels.length || regels.some((r) => !r.klaar_op || r.klaar_op >= vandaag)) return [];
        const deels = o.betaalwijze !== 'bij_afhalen' || Boolean(o.betaald_cents) || o.rest_cents !== o.totaal_cents;
        return [{
            id: o.id, nummer: o.nummer, naam: o.contact_naam?.trim() || o.nummer, openCents: o.rest_cents,
            dag: regels.map((r) => r.klaar_op!).sort().at(-1)!,
            wat: regels.map((r) => (r.aantal === 1 ? r.naam : `${r.aantal}× ${r.naam}`)).join(', '),
            stand: prijs ? 'prijs' : deels ? 'deels' : 'koppelen',
        }];
    }).sort((a, b) => a.dag.localeCompare(b.dag) || a.id - b.id);
}
