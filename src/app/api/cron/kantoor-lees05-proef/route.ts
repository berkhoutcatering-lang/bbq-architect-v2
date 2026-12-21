/**
 * TIJDELIJK — proefknop LEES-05, test 2 (zie src/lib/kantoor/dossier/proefknop.ts).
 * Staat onder /api/cron/ omdat dat pad geen inlog vraagt; de toegang regelt magProefknop.
 * In productie: altijd 404. Eén aanroep per document. Schrijft alleen de kostenregel in ai_usage.
 * Wordt na de proef weggehaald.
 */
import { createHash } from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';
import Anthropic from '@anthropic-ai/sdk';
import { createClient } from '@supabase/supabase-js';
import { estimateAiCostEur } from '@/lib/aiCost';
import { beoordeel, leesOpdracht, magProefknop, proefKenmerk, PROEF_MAX_TOKENS, PROEF_MODEL, PROEF_PLAFOND_CENT } from '@/lib/kantoor/dossier/proefknop';

export const dynamic = 'force-dynamic';
const ORG_HOP_BITES = '3f6f7bfd-4f0d-407e-b505-7c6ab0c2c879';

export async function GET(req: NextRequest) {
    if (!magProefknop(process.env as never, req.nextUrl.searchParams.get('sleutel'))) {
        return new NextResponse('Not found', { status: 404 });
    }
    const tekst = process.env.KANTOOR_PROEF_TEKST!.replace(/\\f/g, '\f').replace(/\\n/g, '\n');
    const kenmerk = proefKenmerk(tekst, (s) => createHash('sha256').update(s).digest('hex'));
    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });

    const { count, error: telFout } = await sb.from('ai_usage').select('id', { count: 'exact', head: true })
        .eq('organization_id', ORG_HOP_BITES).contains('metadata', { proef: kenmerk });
    if (telFout) return NextResponse.json({ gedaan: false, reden: 'kon niet nagaan of de proef al gedraaid heeft' }, { status: 500 });
    if ((count ?? 0) > 0) return NextResponse.json({ gedaan: false, reden: 'dit document is al een keer gelezen' }, { status: 409 });

    const ai = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, maxRetries: 0, timeout: 120_000 });
    let antwoord = '', stop: string | null = null;
    let tin = 0, tout = 0, fout: string | null = null;
    try {
        const r = await ai.messages.create({
            model: PROEF_MODEL, max_tokens: PROEF_MAX_TOKENS, temperature: 0,
            messages: [{ role: 'user', content: leesOpdracht(tekst) }],
        });
        tin = r.usage.input_tokens; tout = r.usage.output_tokens; stop = r.stop_reason;
        antwoord = r.content.map((c) => (c.type === 'text' ? c.text : '')).join('');
    } catch (e) {
        fout = e instanceof Error ? e.message : 'onbekende fout';
    }
    const kostenEur = estimateAiCostEur({ model: PROEF_MODEL, tokens_input: tin, tokens_output: tout });

    await sb.from('ai_usage').insert({
        organization_id: ORG_HOP_BITES, action_type: 'other', model: PROEF_MODEL,
        tokens_input: tin, tokens_output: tout, cost_eur_cents: Math.ceil(kostenEur * 100),
        metadata: { proef: kenmerk, kosten_eur: kostenEur, fout, stop },
    });

    const uitslag = fout ? { gelukt: false as const, reden: fout } : beoordeel(antwoord, tekst);
    return NextResponse.json({
        gedaan: true, kenmerk, regels_in_document: tekst.split('\n').length, model: PROEF_MODEL, tokens_in: tin, tokens_uit: tout, stop,
        kosten_eurocent: Math.round(kostenEur * 10000) / 100, boven_plafond: kostenEur * 100 > PROEF_PLAFOND_CENT,
        uitslag, ruw_antwoord: antwoord,
    });
}
