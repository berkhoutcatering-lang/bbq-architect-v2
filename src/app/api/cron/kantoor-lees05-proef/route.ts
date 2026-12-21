/**
 * TIJDELIJK — proefknop LEES-05 (zie src/lib/kantoor/dossier/proefknop.ts).
 * Staat onder /api/cron/ omdat dat pad geen inlog vraagt; de toegang regelt magProefknop.
 * In productie: altijd 404. Wordt na de proef weggehaald.
 */
import { NextResponse, type NextRequest } from 'next/server';
import Anthropic from '@anthropic-ai/sdk';
import { createClient } from '@supabase/supabase-js';
import { estimateAiCostEur } from '@/lib/aiCost';
import { beoordeel, leesOpdracht, magProefknop, PROEF_KENMERK, PROEF_MAX_TOKENS, PROEF_MODEL, PROEF_PLAFOND_CENT } from '@/lib/kantoor/dossier/proefknop';
import { F_TEST_001_PDF_TEKST } from '@/lib/kantoor/dossier/proef';

export const dynamic = 'force-dynamic';
const ORG_HOP_BITES = '3f6f7bfd-4f0d-407e-b505-7c6ab0c2c879';

export async function GET(req: NextRequest) {
    if (!magProefknop(process.env as never, req.nextUrl.searchParams.get('sleutel'))) {
        return new NextResponse('Not found', { status: 404 });
    }
    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });

    /* Maar één keer: staat er al een kostenregel van deze proef, dan niets doen. */
    const { count, error: telFout } = await sb.from('ai_usage').select('id', { count: 'exact', head: true })
        .eq('organization_id', ORG_HOP_BITES).contains('metadata', { proef: PROEF_KENMERK });
    if (telFout) return NextResponse.json({ gedaan: false, reden: 'kon niet nagaan of de proef al gedraaid heeft' }, { status: 500 });
    if ((count ?? 0) > 0) return NextResponse.json({ gedaan: false, reden: 'de proef heeft al een keer gedraaid' }, { status: 409 });

    const ai = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, maxRetries: 0, timeout: 60_000 });
    let antwoord = '';
    let tin = 0, tout = 0, fout: string | null = null;
    try {
        const r = await ai.messages.create({
            model: PROEF_MODEL, max_tokens: PROEF_MAX_TOKENS, temperature: 0,
            messages: [{ role: 'user', content: leesOpdracht(F_TEST_001_PDF_TEKST) }],
        });
        tin = r.usage.input_tokens; tout = r.usage.output_tokens;
        antwoord = r.content.map((c) => (c.type === 'text' ? c.text : '')).join('');
    } catch (e) {
        fout = e instanceof Error ? e.message : 'onbekende fout';
    }
    const kostenEur = estimateAiCostEur({ model: PROEF_MODEL, tokens_input: tin, tokens_output: tout });
    const kostenCent = Math.round(kostenEur * 10000) / 100;

    /* Altijd de kostenregel vastleggen: ook een mislukte aanroep telt als 'gedraaid'. */
    await sb.from('ai_usage').insert({
        organization_id: ORG_HOP_BITES, action_type: 'other', model: PROEF_MODEL,
        tokens_input: tin, tokens_output: tout, cost_eur_cents: Math.ceil(kostenEur * 100),
        metadata: { proef: PROEF_KENMERK, kosten_eur: kostenEur, fout },
    });

    const uitslag = fout ? { gelukt: false as const, reden: fout } : beoordeel(antwoord);
    return NextResponse.json({
        gedaan: true, model: PROEF_MODEL, tokens_in: tin, tokens_uit: tout,
        kosten_eurocent: kostenCent, boven_plafond: kostenCent > PROEF_PLAFOND_CENT,
        uitslag, ruw_antwoord: antwoord,
    });
}
