import { describe, expect, it, vi } from 'vitest';
import { nepSupabase } from './nepSupabase.test-helper';
import { draaiReceptie } from './receptie';
import type { Twijfelmail } from './twijfelrechter';

const NU = new Date('2026-12-28T06:00:00Z');
const mail = (id: string, ontvangen_at: string) => ({
    id, organization_id: 'o1', van_naam: 'Testhandel', van_email: `${id}@testhandel.test`, onderwerp: 'Factuur 12', stukje: '', map: 'facturen',
    heeft_bijlage: true, van_mij: false, ontvangen_at, created_at: '2026-12-28T04:31:00Z',
});

describe('draaiReceptie', () => {
    it('legt nieuwe mail van een onbekende voor, maar geen oude mail die vanochtend is teruggehaald', async () => {
        const { client } = nepSupabase({ mail_berichten: [mail('nieuw', '2026-12-28T03:00:00Z'), mail('oud', '2026-10-12T09:00:00Z')] });
        const rechter = vi.fn(async (_org: string, _mails: Twijfelmail[]) => ({ voorstellen: [], costCents: 0 }));
        const uit = await draaiReceptie(client, rechter, { nu: NU });
        expect(uit).toMatchObject({ bekeken: 1, twijfel: 1 });
        expect(rechter.mock.calls[0][1].map((m) => m.id)).toEqual(['nieuw']);
    });
    it('is er alleen oude mail, dan vraagt hij de AI niets', async () => {
        const { client } = nepSupabase({ mail_berichten: [mail('oud', '2026-10-12T09:00:00Z')] });
        const rechter = vi.fn(async () => ({ voorstellen: [], costCents: 0 }));
        expect(await draaiReceptie(client, rechter, { nu: NU })).toMatchObject({ bekeken: 0, twijfel: 0 });
        expect(rechter).not.toHaveBeenCalled();
    });
});
