/**
 * Leest de bonnenlezer van buiten: wat zegt hij als de AI het papier wel zag maar het geen bon vindt,
 * en wat als de AI zelf wegviel? Alleen bij het tweede heeft nog een keer (betaald) lezen zin.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const maak = vi.hoisted(() => vi.fn());
vi.mock('@anthropic-ai/sdk', () => ({ default: class { messages = { create: maak }; } }));
vi.mock('@/lib/aiUsageServer', () => ({ logAiUsageServer: async () => undefined }));
vi.mock('@/lib/aiCostCap', () => ({ checkAiCap: async () => ({ status: 'ok', message: null }) }));

import { nepSupabase } from '@/lib/kantoor/nepSupabase.test-helper';
import { leesBon, type BonContext } from './bonExtract';

const zegt = (tekst: string) => ({ content: [{ type: 'text', text: tekst }], usage: { input_tokens: 1, output_tokens: 1 } });
const lees = async () => {
    const { client } = nepSupabase({ bonnen: [], inventory: [], leveranciers: [] });
    const r = await leesBon({ source_type: 'camera', file_data_url: `data:image/png;base64,${Buffer.from('plaatje').toString('base64')}` },
        { supabase: client, orgId: 'o1', userId: 'u1' } as unknown as BonContext);
    return { status: r.status, inhoud: await r.json() as Record<string, unknown> };
};

describe('leesBon als er niets uitkomt', () => {
    beforeEach(() => { vi.stubEnv('ANTHROPIC_API_KEY', 'proef'); maak.mockReset(); });

    it('de AI zag het papier en het is geen bon: dat staat erbij', async () => {
        maak.mockResolvedValue(zegt('{"error":"Dit is een reclameplaatje, geen factuur."}'));
        const r = await lees();
        expect(r.status).toBe(422);
        expect(r.inhoud).toMatchObject({ error: 'extract_failed', message: 'Dit is een reclameplaatje, geen factuur.', geen_bon: true });
    });
    it('de AI was even weg: geen oordeel over het papier', async () => {
        maak.mockRejectedValue(new Error('529 overloaded'));
        const r = await lees();
        expect(r.status).toBe(422);
        expect(r.inhoud.geen_bon).toBe(false);
    });
    it('de AI gaf onzin terug: geen oordeel over het papier', async () => {
        maak.mockResolvedValue(zegt('ik weet het niet'));
        expect((await lees()).inhoud.geen_bon).toBe(false);
    });
});
