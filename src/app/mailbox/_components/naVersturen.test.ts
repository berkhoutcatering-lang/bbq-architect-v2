import { beforeEach, describe, expect, it, vi } from 'vitest';

const { gevraagd, status } = vi.hoisted(() => ({ gevraagd: vi.fn(), status: vi.fn() }));
vi.mock('@/app/kantoor/week/actions', () => ({ markeerGevraagd: gevraagd }));
vi.mock('@/app/verkoop/leads/actions', () => ({ updateLeadStatus: status }));
const { naVersturen } = await import('./naVersturen');

const klaar = { aan: 'bestellen@proef.example', naam: null, onderwerp: 'Bestelling', tekst: '1 krat bier', inkoopOrder: { id: '00000000-0000-4000-8000-0000000000c1', versie: 'v1' } };
const meld = vi.fn();
const na = (v: Partial<Parameters<typeof naVersturen>[1]> = {}) => naVersturen(klaar, { aan: klaar.aan, tekst: klaar.tekst, bestelling: 'onderweg', ...v }, meld);

/* Het vastleggen zelf doet de server, bij het versturen: zie bestellen.db.test.ts. */
describe('na het echt versturen', () => {
    beforeEach(() => { vi.clearAllMocks(); });

    it('de bestelling staat onderweg', async () => {
        await na();
        expect(meld).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('Onderweg'), 'success');
    });
    it('naar een ander adres is nog geen bestelling', async () => {
        await na({ bestelling: 'ander_adres' });
        expect(meld).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('staat nog klaar'), 'warning');
    });
    it('een aangepaste tekst: wel besteld, maar je hoort dat de aantallen die van ervoor zijn', async () => {
        await na({ tekst: '2 krat bier' });
        expect(meld).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('voor je wijziging'), 'warning');
    });
    it('lukte het vastleggen niet, dan staat er dat de mail wel weg is', async () => {
        for (const bestelling of ['niet_vastgelegd' as const, undefined]) {
            meld.mockClear();
            await na({ bestelling });
            expect(meld).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('De mail is weg'), 'error');
        }
    });
    it('een gewone mail raakt geen bestelling', async () => {
        await naVersturen({ aan: 'x', naam: null, onderwerp: '', tekst: '' }, { aan: 'x', tekst: '' }, meld);
        await naVersturen(null, { aan: 'x', tekst: '' }, meld);
        expect([gevraagd, status, meld].every((f) => f.mock.calls.length === 0)).toBe(true);
    });
});
