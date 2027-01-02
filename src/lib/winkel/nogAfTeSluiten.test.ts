import { describe, expect, it } from 'vitest';
import { nogAfTeSluiten, type SluitOrderRij } from './nogAfTeSluiten';

const regel = (klaar_op: string | null, prijs_volgt = false) => ({ naam: 'Rollade', aantal: 1, klaar_op, prijs_volgt });
const order = (id: number, dagen: (string | null)[], extra: Partial<SluitOrderRij> = {}): SluitOrderRij => ({
    id, nummer: `T-${id}`, contact_naam: 'Proef', betaalwijze: 'bij_afhalen', betaalmethode: 'bij_afhalen',
    totaal_cents: 5000, rest_cents: 5000, betaald_cents: null, winkel_order_regels: dagen.map((d) => regel(d)), ...extra,
});
const VANDAAG = '2026-12-28';
const lijst = (...o: SluitOrderRij[]) => nogAfTeSluiten(o, VANDAAG).map((x) => [x.id, x.stand]);

describe('nogAfTeSluiten', () => {
    it('oudste dag eerst, zonder grens van een week', () =>
        expect(lijst(order(1, ['2026-12-24']), order(2, ['2026-11-21']))).toEqual([[2, 'koppelen'], [1, 'koppelen']]));
    it('vandaag, een dag die nog komt of geen dag: niet in de lijst', () =>
        expect(lijst(order(1, [VANDAAG]), order(2, ['2026-12-24', '2026-12-30']), order(3, [null]))).toEqual([]));
    it('zonder open bedrag of al buiten de kassa om geregeld: niet in de lijst', () =>
        expect(lijst(order(1, ['2026-12-24'], { rest_cents: 0 }), order(2, ['2026-12-24'], { betaalmethode: 'buiten_kassa' }))).toEqual([]));
    it('een ontbrekende prijs gaat voor, ook als het bedrag nog nul is', () =>
        expect(lijst(order(1, [], { totaal_cents: 0, rest_cents: 0, winkel_order_regels: [regel('2026-12-24', true)] }))).toEqual([[1, 'prijs']]));
    it('deels vooruit betaald kan niet met een kassabon', () =>
        expect(lijst(order(1, ['2026-12-24'], { betaalwijze: 'reservering', rest_cents: 4750, betaald_cents: 250 }))).toEqual([[1, 'deels']]));
});
