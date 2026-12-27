/** Het Bonnenkistje: welke bon gaat er open, en is dat de verse? Alles verzonnen. De regels zelf staan in _lib/bonLade.test.ts; dit bewaakt dat de pagina ze ook gebruikt. */
import { createElement, type ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { lade, zoek, vers } = vi.hoisted(() => ({ lade: [] as unknown[], zoek: vi.fn(), vers: vi.fn() }));
vi.mock('next/navigation', () => ({ usePathname: () => '/archief', useRouter: () => ({ refresh: () => {} }) }));
vi.mock('nuqs', () => {
    const soort = { withDefault: (d: string) => d };
    return { useQueryState: (_: string, begin: string | null = null) => [begin, () => {}], parseAsStringEnum: () => soort };
});
vi.mock('./actions', () => ({}));
for (const deel of ['Werkbank', 'BonSearchBar', 'ActiveFilterPills', 'BonFilters', 'BonGrid', 'BonTable', 'BonkSnippet', 'EmptyKistje', 'BulkExportSheet', 'DeelLinkSheet', 'InboxList']) vi.doMock(`./_components/${deel}`, () => ({ [deel]: () => null }));
vi.mock('./_components/BonPreview', () => ({ BonPreview: (p: { bon: unknown }) => { lade.push(p.bon); return null; } }));
vi.mock('./_lib/bonLade', async (echt) => ({ ...await echt<object>(), verseBon: vers }));
vi.mock('@/lib/supabase-server', () => {
    const vraag: Record<string, unknown> = { single: async () => ({ data: { organization_id: 'org', organizations: { slug: 'proef' } } }), then: (ok: (r: unknown) => unknown) => Promise.resolve({ count: 1 }).then(ok) };
    for (const f of ['select', 'eq', 'limit']) vraag[f] = () => vraag;
    return { createServerSupabase: async () => ({ auth: { getUser: async () => ({ data: { user: { id: 'eigenaar' } } }) }, from: () => vraag }) };
});
vi.mock('@/lib/dal/bonnen', () => ({ searchBonnen: zoek, ...Object.fromEntries(['listLeveranciersWithCounts', 'listDistinctTags', 'listDistinctRgs', 'listInboxFacturen', 'getWerkbank', 'listBonAuditLog', 'listStockMovementsForBon'].map((f) => [f, async () => []])) }));

const { ArchiefClient } = await import('./_client');
const { default: ArchiefPage } = await import('./page');
type Kist = ComponentProps<typeof ArchiefClient>;
const bon = (id: number, winkel: string) => ({ id, winkel }) as Kist['bonnen'][number];

describe('Bonnenkistje', () => {
    beforeEach(() => { lade.length = 0; vers.mockReset(); zoek.mockReset(); zoek.mockImplementation(async (_sb: unknown, _org: string, i: { id?: number }) => ({ bonnen: i.id ? [bon(i.id, 'uit de link')] : [], bedragTotaal: 0 })); });

    it('de lade toont de bon zoals verseBon hem geeft, niet de kopie van toen hij tikte', () => {
        const uitLink = bon(1, 'uit de link'), lijst = [bon(1, 'uit de lijst'), bon(2, 'een andere')], uitkomst = bon(1, 'vers');
        vers.mockReturnValue(uitkomst);
        renderToStaticMarkup(createElement(ArchiefClient, { bonnen: lijst, bedragTotaal: 0, leveranciers: [], tags: [], rgs: [], inboxItems: [], werkbank: {} as Kist['werkbank'], orgSlug: 'proef', orgEmail: 'proef@voorbeeld.test', isEmpty: true, beginBon: uitLink, loadAudit: async () => [], loadStock: async () => [] }));
        expect(vers).toHaveBeenCalledWith(uitLink, lijst, uitLink);
        expect(lade).toEqual([uitkomst]);
    });

    const open = async (nummer: unknown) => {
        const pagina = await ArchiefPage({ searchParams: Promise.resolve({ bon: nummer as string }) }) as { props: Kist };
        return { bon: pagina.props.beginBon, gevraagd: zoek.mock.calls.map(([, , i]) => i.id).filter((id) => id !== undefined) };
    };
    it('een link met een bonnummer opent die bon', async () => {
        expect(await open('12')).toEqual({ bon: bon(12, 'uit de link'), gevraagd: [12] });
    });
    it.each([['100000000000000000000'], ['1e400'], ['-3'], ['0'], ['1.5'], ['abc'], [''], [undefined], [['12', '13']]])('een link met %s vraagt niets aan de database en opent niets', async (nummer) => {
        expect(await open(nummer)).toEqual({ bon: null, gevraagd: [] });
    });
});
