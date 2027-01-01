import { describe, expect, it } from 'vitest';
import { getMargin } from '@/components/menu/helpers';

/* Een marge bestaat alleen met een eigen verkoopprijs én een kostprijs. Zonder
   prijs rekende dit tegen de hele menuprijs, en kwam elk gerecht op 90%+. */
type G = Parameters<typeof getMargin>[0];
const gerecht = (p: Partial<G>): G => ({ kostprijs_pp: null, verkoopprijs: null, prijs: null, ...p } as G);

describe('marge van een gerecht', () => {
    it('rekent met de eigen verkoopprijs', () => expect(getMargin(gerecht({ kostprijs_pp: 5, verkoopprijs: 20 }))).toBe(75));
    it('bestaat niet zonder eigen verkoopprijs', () => expect(getMargin(gerecht({ kostprijs_pp: 0.45 }))).toBeNull());
    it('bestaat niet zonder kostprijs: onbekend is geen 100%', () => expect(getMargin(gerecht({ verkoopprijs: 20 }))).toBeNull());
    it('rekent de componenten-rollup als bekende kostprijs', () => expect(getMargin(gerecht({ total_cost_cents: 500, verkoopprijs: 20 }))).toBe(75));
});
