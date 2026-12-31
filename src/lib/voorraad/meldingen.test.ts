import { beforeEach, describe, expect, it, vi } from 'vitest';
import { nepDatabase } from '@/lib/onderhoud/nepDatabase.test-helper';

const db = vi.hoisted(() => ({ svc: null as unknown }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/supabase-server', () => ({ createServiceSupabase: () => db.svc }));
vi.mock('@/lib/serverMail', () => ({ sendServerMail: async () => ({ success: true }) }));
import { evalueerKeukenMeldingen, evalueerWinkelMeldingen } from './meldingen';

const nr = (i: number) => String(i).padStart(5, '0');
const product = (id: string) => ({ id, organization_id: 'org', naam: `Proef ${id}`, eenheid: 'stuk', voorraad: null, drempel: null, actief: true });
const stuk = (i: number, product_id: string, tht: string) => ({ id: nr(i), organization_id: 'org', status: 'op_voorraad', winkel_product_id: product_id, tht });

describe('voorraadmeldingen lezen alles', () => {
    beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => {}); });
    it('ziet ook het verlopen pakje nummer 1201', async () => {
        const n = nepDatabase({ winkel_producten: [product('a'), product('b')], winkel_stuks: [...Array.from({ length: 1200 }, (_, i) => stuk(i, 'a', '2099-01-01')), stuk(1200, 'b', '2020-01-01')] });
        db.svc = n.svc;
        expect((await evalueerWinkelMeldingen('org')).map((m) => [m.item_id, m.soort])).toContainEqual(['b', 'tht_verlopen']);
    });
    it('een mislukte lezing ruimt geen meldingen op', async () => {
        const staat = [{ organization_id: 'org', bron: 'winkel', item_id: 'a', soort: 'voorraad_op', sleutel: '1' }, { organization_id: 'org', bron: 'keuken', item_id: '1', soort: 'voorraad_op', sleutel: '2' }];
        const n = nepDatabase({ voorraad_melding_staat: [...staat] }, { fout: ['winkel_producten', 'inventory'] });
        db.svc = n.svc;
        await evalueerWinkelMeldingen('org');
        await evalueerKeukenMeldingen('org');
        expect(n.tabellen.voorraad_melding_staat).toHaveLength(2);
    });
});
