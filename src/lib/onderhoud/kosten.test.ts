import { describe, expect, it, vi } from 'vitest';
import { amsterdamDag, boekKosten, controleerNoodrem, eurVan, NoodremFout, NOODREM_EUR, perKettingPerDag, pieken, prijsClaude, prijsGemini, OVERIG } from './kosten';

/* Nep-database voor de noodrem: vandaag is er `uitgegeven` euro geboekt. */
async function controleerKoppelNoodremDummy(uitgegeven: number) {
    const nu = new Date('2026-12-20T12:00:00Z');
    const rijen = [{ ketting: 'drank', created_at: '2026-12-20T09:00:00Z', cost_eur_cents: Math.round(uitgegeven * 100), metadata: { kosten_eur: uitgegeven } }];
    const keten = (data: unknown) => {
        const q: Record<string, unknown> = {};
        for (const f of ['select', 'gte', 'limit', 'eq', 'order', 'range']) q[f] = () => q;
        q.maybeSingle = async () => ({ data: null, error: null });
        q.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data, error: null }).then(ok);
        q.upsert = async () => ({ error: null });
        return q;
    };
    const svc = { from: (t: string) => keten(t === 'ai_usage' ? rijen : null) };
    return controleerNoodrem(svc as never, 'drank', nu);
}

describe('prijzen', () => {
    it('Claude Haiku 5.5: een korte foutuitleg kost een fractie van een cent', () => {
        const eur = prijsClaude('claude-haiku-5-5', { input_tokens: 600, output_tokens: 200 });
        expect(eur).toBeGreaterThan(0);
        expect(eur).toBeLessThan(0.001);
    });
    it('Gemini 3 Pro Image 2K ≈ € 0,12 per beeld, Flash 1K ≈ € 0,06', () => {
        expect(prijsGemini('gemini-3-pro-image', { beelden: 1, maat: '2K' })).toBeCloseTo(0.134 * 0.93, 4);
        expect(prijsGemini('gemini-3.1-flash-image', { beelden: 2, maat: '1K' })).toBeCloseTo(2 * 0.067 * 0.93, 4);
        expect(prijsGemini('gemini-nano-banana-3', { beelden: 1, maat: '2K' })).toBeCloseTo(0.0504 * 0.93, 4);
        /* Onbekend model: het dure tarief, liever te hoog dan te laag. */
        expect(prijsGemini('gemini-9-image', { beelden: 1 })).toBeCloseTo(0.134 * 0.93, 4);
    });
});

describe('per ketting per dag', () => {
    const rij = (ketting: string | null, created_at: string, eur: number) => ({ ketting, created_at, cost_eur_cents: Math.round(eur * 100), metadata: { kosten_eur: eur } });
    it('telt exact, ook onder een cent, en zet regels zonder ketting bij "overig (app)"', () => {
        const d = perKettingPerDag([
            rij('drank', '2026-12-20T08:00:00Z', 0.004), rij('drank', '2026-12-20T09:00:00Z', 0.004),
            rij(null, '2026-12-20T10:00:00Z', 0.12), rij('drank', '2026-12-19T22:30:00Z', 0.5),
        ]);
        expect(d.find((x) => x.ketting === 'drank' && x.dag === '2026-12-20')).toMatchObject({ aanroepen: 2 });
        expect(d.find((x) => x.ketting === 'drank' && x.dag === '2026-12-20')!.eur).toBeCloseTo(0.008, 6);
        expect(d.find((x) => x.ketting === OVERIG)?.eur).toBeCloseTo(0.12);
        /* 22:30 UTC op 19 dec is 23:30 in Amsterdam: nog 19 dec. */
        expect(amsterdamDag('2026-12-19T22:30:00Z')).toBe('2026-12-19');
        expect(amsterdamDag('2026-12-19T23:30:00Z')).toBe('2026-12-20');
    });
    it('oude regels zonder kosten_eur vallen terug op hele centen', () => {
        expect(eurVan({ ketting: null, created_at: '', cost_eur_cents: 7, metadata: {} })).toBeCloseTo(0.07);
    });
    it('piek: meer dan 3× het gemiddelde en minstens € 0,50', () => {
        const dagen = [
            { ketting: 'studio', dag: '2026-12-20', eur: 3, aanroepen: 20 },
            ...Array.from({ length: 14 }, (_, i) => ({ ketting: 'studio', dag: `2026-12-${String(5 + i).padStart(2, '0')}`, eur: 0.3, aanroepen: 2 })),
            { ketting: 'drank', dag: '2026-12-20', eur: 0.2, aanroepen: 4 },
        ];
        expect(pieken(dagen, '2026-12-20').map((p) => p.ketting)).toEqual(['studio']);
    });
});

describe('noodrem en boeken', () => {
    it('grens is € 10', () => expect(NOODREM_EUR).toBe(10));
    it('NoodremFout zegt het bedrag', () => {
        expect(new NoodremFout(10.4).message).toMatch(/10\.40/);
    });
    it('boeken breekt nooit de aanroep', async () => {
        const svc = { from: () => ({ insert: vi.fn(async () => { throw new Error('db weg'); }) }) };
        await expect(boekKosten(svc as never, { orgId: 'o', ketting: 'drank', klus: 'x', model: 'm', eur: 0.01 })).resolves.toBeUndefined();
    });
    it('controleerNoodrem: onder de grens gebeurt niets, erboven stopt hij', async () => {
        await expect(controleerKoppelNoodremDummy(9.99)).resolves.toBeUndefined();
        await expect(controleerKoppelNoodremDummy(10.01)).rejects.toBeInstanceOf(NoodremFout);
    });
});
