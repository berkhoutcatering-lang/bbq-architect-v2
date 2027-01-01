import { describe, expect, it, vi } from 'vitest';
import { nepDatabase } from '@/lib/onderhoud/nepDatabase.test-helper';

vi.mock('@/lib/supabase-server', () => ({ createServiceSupabase: () => { throw new Error('niet in een test'); } }));
import { maakSupabaseStore } from './supabaseStore';
import { laadWinkelOverzicht } from './winkelOverzicht';

const nr = (i: number) => String(i).padStart(5, '0');
const NU = new Date('2027-01-05T10:00:00Z');

/* De database geeft hooguit duizend rijen per vraag, ook als je om twintigduizend vraagt. */
describe('de winkel telt ook boven de duizend rijen', () => {
    const stuks = Array.from({ length: 2300 }, (_, i) => ({ id: nr(i), organization_id: 'org', bron: 'prijscode', status: 'op_voorraad', winkel_product_id: 'p', code: nr(i), tht: i === 2299 ? '2027-01-06' : '2027-02-01', prijs_cents: 100 }));
    it('pakjes per product', async () => {
        const store = maakSupabaseStore(nepDatabase({ winkel_stuks: stuks }).svc);
        const r = await store.laadPakjes('org');
        expect(JSON.stringify(r instanceof Map ? [...r] : r)).toContain('2300');
    });
    it('verkoop en stuks in het winkeloverzicht, de kortste houdbaarheid eerst', async () => {
        const regels = Array.from({ length: 1500 }, (_, i) => ({ id: nr(i), soort: 'verkoop', aantal: 1, bedrag_cents: 100, onderdelen: null, toonbank_bonnen: { gebeurd_at: '2027-01-04T10:00:00Z', status: 'afgerond' } }));
        const o = await laadWinkelOverzicht(nepDatabase({ winkel_stuks: stuks, toonbank_bon_regels: regels }).svc, NU);
        expect([o.regels.length, o.stuks.length, o.stuks[0].id]).toEqual([1500, 2300, '02299']);
        expect(o.ontbreekt).toMatchObject({ stuks: false, verkoop: false });
    });
    it('niet te lezen blijft "ontbreekt", geen halve lijst', async () => {
        const stil = vi.spyOn(console, 'error').mockImplementation(() => {});
        const o = await laadWinkelOverzicht(nepDatabase({ winkel_stuks: stuks }, { fout: ['winkel_stuks', 'toonbank_bon_regels'] }).svc, NU);
        expect([o.stuks, o.regels, o.ontbreekt.stuks, o.ontbreekt.verkoop]).toEqual([[], [], true, true]);
        stil.mockRestore();
    });
});
