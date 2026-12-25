// POST /api/souschef — één beurt van het souschef-gesprek, als stroom (SSE).
// Ontwerp: docs/superpowers/specs/2026-12-03-souschef-in-bbq-architect-design.md
import Anthropic from '@anthropic-ai/sdk';
import { NextResponse } from 'next/server';
import { estimateAiCostCents } from '@/lib/aiCost';
import { checkAiCapServer, logAiUsageServer } from '@/lib/aiUsageServer';
import { checkRateLimit } from '@/lib/rateLimit';
import { createServerSupabase, createServiceSupabase } from '@/lib/supabase-server';
import { bewaarGesprek, zorgVoorGesprek } from '@/lib/souschef/gesprek';
import type { SouschefGebeurtenis } from '@/lib/souschef/kaarten';
import { maakKist } from '@/lib/souschef/kist';
import { draaiBeurt } from '@/lib/souschef/lus';
import { amsterdamDatum } from '@/lib/souschef/tijd';
import { telFotos } from '@/lib/souschef/productfoto';
import { leesVerzoek } from '@/lib/souschef/verzoek';

export const runtime = 'nodejs';
export const maxDuration = 60;

export async function POST(req: Request) {
    const sb = await createServerSupabase();
    const { data: { user } } = await sb.auth.getUser();
    if (!user) return NextResponse.json({ error: 'Log opnieuw in.' }, { status: 401 });
    const { data: lid } = await sb.from('organization_members').select('organization_id, role')
        .eq('user_id', user.id).eq('status', 'active').order('created_at').limit(1).maybeSingle();
    const orgId = lid?.organization_id as string | undefined;
    if (!orgId) return NextResponse.json({ error: 'Je bent geen lid van een organisatie.' }, { status: 403 });

    const rl = checkRateLimit(`souschef:${user.id}`, 30);
    if (!rl.allowed) return NextResponse.json({ error: `Je stuurt te snel berichten. Probeer het over ${rl.resetInSeconds}s opnieuw.` }, { status: 429 });
    const cap = await checkAiCapServer(orgId);
    if (!cap.allowed) return NextResponse.json({ error: 'Het AI-tegoed van deze maand is op.' }, { status: 429 });

    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) return NextResponse.json({ error: 'ANTHROPIC_API_KEY ontbreekt.' }, { status: 500 });

    const nu = new Date();
    const verzoek = leesVerzoek(await req.json().catch(() => null), nu);
    if (verzoek.ok === false) return NextResponse.json({ error: verzoek.fout }, { status: 400 });

    const gesprek = await zorgVoorGesprek(sb, orgId, user.id, amsterdamDatum(nu));
    const kist = maakKist({ sb, svc: createServiceSupabase(), orgId, userId: user.id, gesprekId: gesprek.id, nu, bijlage: verzoek.bijlage, fotos: telFotos(gesprek.berichten) + (verzoek.foto ? 1 : 0), eigenaar: lid?.role === 'Admin' });
    const client = new Anthropic({ apiKey });

    const encoder = new TextEncoder();
    const stroom = new ReadableStream<Uint8Array>({
        async start(controller) {
            let open = true;
            const stuur = (g: SouschefGebeurtenis) => {
                if (!open) return;
                try { controller.enqueue(encoder.encode(`data: ${JSON.stringify(g)}\n\n`)); } catch { open = false; }
            };
            try {
                const beurt = await draaiBeurt({ client, geschiedenis: gesprek.berichten, nieuw: verzoek.bericht, kist, stuur });
                await bewaarGesprek(sb, gesprek.id, [...gesprek.berichten, ...beurt.toegevoegd]);
                await logAiUsageServer({
                    organization_id: orgId, user_id: user.id, action_type: 'chat', model: beurt.model,
                    tokens_input: beurt.gebruik.input, tokens_output: beurt.gebruik.output,
                    tokens_cache_read: beurt.gebruik.cacheLezen, tokens_cache_creation: beurt.gebruik.cacheSchrijven,
                    cost_eur_cents: estimateAiCostCents({ model: beurt.model, tokens_input: beurt.gebruik.input, tokens_output: beurt.gebruik.output, tokens_cache_read: beurt.gebruik.cacheLezen, tokens_cache_creation: beurt.gebruik.cacheSchrijven }),
                    metadata: { bron: 'souschef', rondes: beurt.rondes },
                });
                stuur({ type: 'klaar', gesprekId: gesprek.id });
            } catch (e) {
                console.error('[souschef]', e);
                const bericht = e instanceof Anthropic.RateLimitError ? 'Even te druk bij Claude, probeer het zo opnieuw.'
                    : e instanceof Anthropic.APIError ? 'Claude gaf een fout. Probeer het opnieuw.'
                    : 'Er ging iets mis. Probeer het opnieuw.';
                stuur({ type: 'fout', bericht });
            } finally {
                open = false;
                try { controller.close(); } catch { /* al dicht */ }
            }
        },
    });
    return new Response(stroom, { headers: { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', 'X-Accel-Buffering': 'no' } });
}
