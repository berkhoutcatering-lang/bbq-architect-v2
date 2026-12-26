import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';

const laadJaarVerkoop = vi.hoisted(() => vi.fn());
vi.mock('@/lib/btwAangifteBronnen', () => ({ laadJaarVerkoop }));
import { formatContext, loadPageContext } from './bbq-context';

/** Een lege database: de omzet komt uit de gedeelde lader, niet uit eigen queries van de chat. */
const leeg = new Proxy({}, { get: (_t, k) => (k === 'then' ? (ok: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(ok) : () => leeg) }) as unknown as SupabaseClient;
const bron = { from: () => leeg } as unknown as SupabaseClient;
const jaar = new Date().getFullYear();
const factuur = (datum: string, prijs: number, status = 'betaald') => ({ datum, status, items: [{ qty: 1, prijs, btw: 9 }] });

describe('de chat op Financiën', () => {
    beforeEach(() => laadJaarVerkoop.mockReset());

    it('noemt de omzet van kassa, webshop en facturen, met vorig jaar ernaast', async () => {
        laadJaarVerkoop.mockImplementation(async (_sb: unknown, _org: string, j: number) => j === jaar
            ? { jaar: j, facturen: [factuur(`${j}-01-01`, 200, 'verzonden')], verkoop: [{ datum: `${j}-01-01`, btw_pct: 9, omzet: 1000, btw: 90, bron: 'toonbank' }], fout: null }
            : { jaar: j, facturen: [factuur(`${j}-01-01`, 600), factuur(`${j}-12-31`, 5000)], verkoop: [], fout: null });
        const ctx = await loadPageContext('/financien', bron, 'org-1');
        expect(ctx).toMatchObject({ omzet_jaar: 1200, omzet_vorig_jaar: 5600 });
        const tekst = formatContext('/financien', ctx).replace(/\u00a0/g, ' ');
        expect(tekst).toContain(`Omzet ${jaar}, zonder btw: € 1.200,00 (kassa € 1.000,00, facturen € 200,00).`);
        expect(tekst).toContain(`Omzet ${jaar - 1}, zonder btw: € 5.600,00 (facturen € 5.600,00).`);
    });

    it('vergelijkt met dezelfde periode vorig jaar, niet met het hele jaar', async () => {
        laadJaarVerkoop.mockImplementation(async (_sb: unknown, _org: string, j: number) => ({
            jaar: j, verkoop: [], fout: null, facturen: j === jaar ? [factuur(`${j}-01-01`, 150)] : [factuur(`${j}-01-01`, 100)],
        }));
        expect(await loadPageContext('/financien', bron, 'org-1')).toMatchObject({ yoyDelta: { absoluut: 50, pct: 50 } });
    });

    it('noemt geen bedrag als de kassa niet te lezen is', async () => {
        laadJaarVerkoop.mockResolvedValue({ jaar, facturen: [factuur(`${jaar}-01-01`, 200)], verkoop: [], fout: 'Webshop niet te lezen: x' });
        const ctx = await loadPageContext('/financien', bron, 'org-1');
        expect(ctx).toMatchObject({ omzet_jaar: null, omzet_vorig_jaar: null, yoyDelta: null });
        const tekst = formatContext('/financien', ctx);
        expect(tekst).toContain('niet te lezen');
        expect(tekst).not.toContain('200');
    });
});
