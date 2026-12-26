import { describe, expect, it, vi } from 'vitest';
import { nepSupabase } from '@/lib/kantoor/nepSupabase.test-helper';
import type { BtwStand } from '@/lib/kantoor/cijfers/btw';
import { maakOverzichten, type OverzichtHulp } from './maakOverzicht';

const NU = new Date('2026-12-26T06:00:00Z');
const FEITEN = ['Gisteren: € 812,50.'];
function opzet(orgs: { id: string; plan: string }[], over: Partial<OverzichtHulp> = {}) {
    const { client, db } = nepSupabase({ organizations: orgs, finance_copilot_daily_summary: [] });
    const hulp = {
        feiten: vi.fn(over.feiten ?? (async () => ({ feiten: FEITEN, btw: null as BtwStand | null, mist: [] as string[] }))),
        magLezen: vi.fn(over.magLezen ?? (async () => null)),
        schrijf: vi.fn(over.schrijf ?? (async () => 'Gisteren was goed voor € 812,50. Zullen we kijken wat het best liep?')),
    } satisfies OverzichtHulp;
    return { db, hulp, draai: () => maakOverzichten(client, hulp, NU) };
}

describe('maakOverzichten', () => {
    it('maakt voor elk betalend bedrijf een zin van vandaag, ook voor enterprise', async () => {
        const t = opzet([{ id: 'o1', plan: 'enterprise' }, { id: 'o2', plan: 'professional' }, { id: 'o3', plan: 'starter' }]);
        expect(await t.draai()).toMatchObject({ gemaakt: 2, mislukt: 0, fouten: [] });
        expect(t.db.finance_copilot_daily_summary.map((r) => [r.organization_id, r.date])).toEqual([['o1', '2026-12-26'], ['o2', '2026-12-26']]);
        expect(t.db.finance_copilot_daily_summary[0].summary_md).toContain('€ 812,50');
    });
    it('geen enkel bedrijf gevonden is een fout, geen groen bolletje dat niets doet', async () => {
        expect(await opzet([{ id: 'o3', plan: 'starter' }]).draai()).toMatchObject({ gemaakt: 0, mislukt: 1 });
    });
    it('een zin met een verzonnen bedrag wordt niet bewaard, en de reden staat erbij', async () => {
        const t = opzet([{ id: 'o1', plan: 'enterprise' }], { schrijf: async () => 'Je staat op € 22.561 omzet.' });
        const uit = await t.draai();
        expect(uit).toMatchObject({ gemaakt: 0, mislukt: 1 });
        expect(uit.fouten[0]).toContain('22.561');
        expect(t.db.finance_copilot_daily_summary).toHaveLength(0);
        expect(t.hulp.schrijf).toHaveBeenCalledTimes(1);
    });
    it('budget op of cijfers niet te lezen: geen AI-kosten, wel de reden', async () => {
        const vol = opzet([{ id: 'o1', plan: 'enterprise' }], { magLezen: async () => 'het AI-budget van deze maand is op' });
        expect(await vol.draai()).toMatchObject({ mislukt: 1, fouten: ['het AI-budget van deze maand is op'] });
        expect(vol.hulp.schrijf).not.toHaveBeenCalled();
        const mist = opzet([{ id: 'o1', plan: 'enterprise' }], { feiten: async () => ({ feiten: FEITEN, btw: null, mist: ['de omzet'] }) });
        expect(await mist.draai()).toMatchObject({ mislukt: 1, fouten: ['niet te lezen: de omzet'] });
        expect(mist.hulp.schrijf).not.toHaveBeenCalled();
    });
    it('staat er al een zin van vandaag, dan vraagt hij de AI niet nog eens', async () => {
        const t = opzet([{ id: 'o1', plan: 'enterprise' }]);
        await t.draai();
        expect(await t.draai()).toMatchObject({ gemaakt: 0, al_klaar: 1, mislukt: 0 });
        expect(t.hulp.schrijf).toHaveBeenCalledTimes(1);
        expect(t.db.finance_copilot_daily_summary).toHaveLength(1);
    });
    it('niets te melden: geen zin, geen kosten en geen storing', async () => {
        const t = opzet([{ id: 'o1', plan: 'enterprise' }], { feiten: async () => ({ feiten: [], btw: null, mist: [] }) });
        expect(await t.draai()).toMatchObject({ gemaakt: 0, stil: 1, mislukt: 0 });
        expect(t.hulp.schrijf).not.toHaveBeenCalled();
    });
    it('gaat het bij één bedrijf mis, dan krijgt het volgende gewoon zijn zin', async () => {
        let n = 0;
        const t = opzet([{ id: 'o1', plan: 'enterprise' }, { id: 'o2', plan: 'enterprise' }], { schrijf: async () => { if (n++ === 0) throw new Error('529 overloaded'); return 'Gisteren was goed voor € 812,50.'; } });
        expect(await t.draai()).toMatchObject({ gemaakt: 1, mislukt: 1, fouten: ['529 overloaded'] });
    });
});
