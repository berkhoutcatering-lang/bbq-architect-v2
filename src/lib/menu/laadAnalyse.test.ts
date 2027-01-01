import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { BcgMatrix } from '@/components/menu/analyse/BcgMatrix';
import { HealthView } from '@/components/menu/analyse/HealthView';
import { bouwAnalyse, kostPerGast, kostenPerGerecht } from './bcgAnalysis';
import { laadAnalyse } from './laadAnalyse';

/* Alles verzonnen. */
const nep = (tabellen: Record<string, unknown[] | 'stuk'>) => ({ from: (t: string) => {
    const q: Record<string, unknown> = {};
    for (const k of ['select', 'order']) q[k] = () => q;
    q.range = async (a: number, b: number) => { const r = tabellen[t] ?? []; return r === 'stuk' ? { data: null, error: { message: 'storing' } } : { data: r.slice(a, b + 1), error: null }; };
    return q;
} }) as never;

const voorraad = [{ naam: 'Proefvlees', unit: 'kg', purchase_price: 20, yield_factor: 1 }];
const gerecht = (id: number, o = {}) => ({ id, naam: `Proef ${id}`, gang_slug: 'bite', kostprijs_pp: null, total_cost_cents: null, verkoopprijs: null, ingredient_costs: [], ...o }) as never;
const uitIngredienten = gerecht(1, { ingredient_costs: [{ naam: 'Proefvlees', qty_pp: 200, unit: 'g', yield: 1 }] });

describe('één kostprijs voor Marges en Analyse', () => {
    it('rekent een gerecht dat alleen ingrediënten heeft op allebei hetzelfde', () => {
        expect(kostPerGast(uitIngredienten, voorraad)).toBe(4);
        expect(bouwAnalyse([uitIngredienten], [], [], voorraad).gerechten[0].foodcostPP).toBe(4);
        const kosten = kostenPerGerecht([uitIngredienten, gerecht(2)], voorraad);
        expect(kosten).toEqual({ 1: 4, 2: 0 });
        expect(renderToStaticMarkup(createElement(BcgMatrix, { gerechten: [uitIngredienten, gerecht(2)], kosten, popularity: {} }))).toContain('Puzzels (1)');
        expect(renderToStaticMarkup(createElement(HealthView, { gerechten: [uitIngredienten], kosten, componentCount: 0, componentenZonderVerlies: 0 })).replace(/\u00a0/g, ' ')).toMatch(/Middelste kostprijs: <strong[^>]*>€ ?4,00/);
    });
    it('telt een ingrediënt zonder bekende prijs niet als nul: dan is de kostprijs onbekend', () => {
        expect(kostPerGast(gerecht(3, { ingredient_costs: [{ naam: 'Proefvlees', qty_pp: 200, unit: 'g' }, { naam: 'Onbekend kruid', qty_pp: 5, unit: 'g' }] }), voorraad)).toBe(0);
        expect(kostPerGast(gerecht(3, { kostprijs_pp: 6, ingredient_costs: [{ naam: 'Onbekend kruid', qty_pp: 5, unit: 'g' }] }), voorraad)).toBe(6);
    });
});

describe('laden', () => {
    it('leest alles, ook voorbij de duizend', async () => {
        const uit = await laadAnalyse(nep({ gerechten: [uitIngredienten], events: Array.from({ length: 1500 }, (_, id) => ({ id })), inventory: voorraad }), '*');
        expect(uit).toMatchObject({ fout: false, voorraad });
        expect(uit.events).toHaveLength(1500);
    });
    it('een mislukte lezing is een fout, geen nul', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        for (const t of ['gerechten', 'events', 'offertes', 'inventory']) expect(await laadAnalyse(nep({ gerechten: [uitIngredienten], [t]: 'stuk' }), '*')).toMatchObject({ fout: true, gerechten: [] });
    });
    it('zegt "onbekend" als de componenten niet te tellen waren', () => {
        const html = renderToStaticMarkup(createElement(HealthView, { gerechten: [uitIngredienten], kosten: { 1: 4 }, componentCount: null, componentenZonderVerlies: null }));
        expect(html).toContain('onbekend');
        expect(html).not.toContain('Nog geen componenten');
    });
});
