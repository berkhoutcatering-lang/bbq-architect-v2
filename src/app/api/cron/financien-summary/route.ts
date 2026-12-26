/**
 * GET/POST /api/cron/financien-summary — elke ochtend één of twee zinnen bovenaan Financiën.
 *
 * De cijfers komen uit dezelfde telling als de voordeur en het weekrapport; de AI schrijft er alleen een
 * zin van. Zie src/lib/financien/overzicht.ts. Het scherm leest hem via GET /api/financien/summary.
 * Schema: 06:00 UTC. Auth: CRON_SECRET header.
 */
import Anthropic from '@anthropic-ai/sdk';
import { NextResponse } from 'next/server';
import { estimateAiCostCents } from '@/lib/aiCost';
import { checkAiCap } from '@/lib/aiCostCap';
import { logAiUsageServer } from '@/lib/aiUsageServer';
import { metLogboek } from '@/lib/cron/logboek';
import { maakOverzichten } from '@/lib/financien/maakOverzicht';
import { overzichtFeiten, SYSTEEM, vraag } from '@/lib/financien/overzicht';
import { laadCijfers, laadOmzetStand } from '@/lib/kantoor/cijfers/laden';
import { controleerNoodrem, NoodremFout } from '@/lib/onderhoud/kosten';
import { createServiceSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const maxDuration = 60;

const MODEL = 'claude-sonnet-4-6';
/** Ruim boven wat één zin kost: zo stopt hij vóór het maandbudget, niet erna. */
const SCHATTING_EUR = 0.03;
/** Twee pogingen passen zo binnen de minuut van Vercel: een AI die hangt geeft dan een regel in het logboek. */
const WACHTTIJD_MS = 20_000;

async function verwerk(req: Request) {
    const geheim = process.env.CRON_SECRET;
    if (!geheim || req.headers.get('authorization') !== `Bearer ${geheim}`) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    /* De testversie deelt de live database. */
    if (process.env.VERCEL_ENV !== 'production') return NextResponse.json({ error: 'alleen op de echte site' }, { status: 403 });
    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) return NextResponse.json({ error: 'geen sleutel voor de AI' }, { status: 503 });

    const nu = new Date(), svc = createServiceSupabase(), ai = new Anthropic({ apiKey, maxRetries: 1 });
    const uit = await maakOverzichten(svc, {
        async feiten(orgId) {
            const [omzet, c] = await Promise.all([laadOmzetStand(svc, orgId, nu), laadCijfers(svc, orgId, nu)]);
            return { feiten: c.week ? overzichtFeiten({ omzet, week: c.week, btw: c.btw }) : [], btw: c.btw, mist: c.mist };
        },
        async magLezen(orgId) {
            const cap = await checkAiCap(orgId, SCHATTING_EUR);
            if (cap.status === 'hard_block') return cap.message;
            try { await controleerNoodrem(svc, 'financien-summary'); return null; }
            catch (e) { if (e instanceof NoodremFout) return e.message; throw e; }
        },
        async schrijf(orgId, feiten) {
            const r = await ai.messages.create({ model: MODEL, max_tokens: 300, system: SYSTEEM, messages: [{ role: 'user', content: vraag(feiten) }] }, { timeout: WACHTTIJD_MS });
            const tokens = {
                tokens_input: r.usage.input_tokens, tokens_output: r.usage.output_tokens,
                tokens_cache_read: r.usage.cache_read_input_tokens ?? 0, tokens_cache_creation: r.usage.cache_creation_input_tokens ?? 0,
            };
            await logAiUsageServer({ organization_id: orgId, action_type: 'other', model: MODEL, ...tokens, cost_eur_cents: estimateAiCostCents({ model: MODEL, ...tokens }), metadata: { feature: 'finance_copilot_summary' } });
            return r.content.map((b) => (b.type === 'text' ? b.text : '')).join('');
        },
    }, nu);
    return NextResponse.json({ ok: uit.mislukt === 0, ...uit });
}

export const GET = metLogboek('financien-summary', verwerk);
export const POST = GET;
