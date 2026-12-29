/**
 * Eén aanroep van Claude voor een paspoort-agent. Server-only.
 * Logt elke aanroep in ai_usage (feature kantoor_paspoort, met agent en
 * ketting), zodat de Kostenteller (chat 1) de kosten per ketting kan tellen.
 */
import Anthropic from '@anthropic-ai/sdk';
import { logAiUsageServer } from '@/lib/aiUsageServer';
import { estimateAiCostCents } from '@/lib/aiCost';
import { geldigeBron, type Bron } from './vakjes';
import { haalJson, PASPOORT_MODEL, type AgentNaam } from './agents';

export interface ClaudeUitslag {
    json: unknown;
    gezien: Bron[];
    kostenCents: number;
}

/** Alle URL's die echt voorkwamen: zoekresultaten, gelezen pagina's en citaten. */
export function verzamelGezien(content: unknown[]): Bron[] {
    const uit = new Map<string, Bron>();
    const zet = (url: unknown, titel: unknown) => {
        if (typeof url !== 'string' || uit.has(url)) return;
        const b = { url, titel: typeof titel === 'string' && titel ? titel.slice(0, 160) : url };
        if (geldigeBron(b)) uit.set(url, b);
    };
    for (const b of content as { type?: string; content?: unknown; citations?: unknown }[]) {
        if (b?.type === 'web_search_tool_result' && Array.isArray(b.content)) {
            for (const r of b.content as { url?: unknown; title?: unknown }[]) zet(r.url, r.title);
        }
        if (b?.type === 'web_fetch_tool_result' && b.content && typeof b.content === 'object') {
            const c = b.content as { url?: unknown; content?: { title?: unknown } };
            zet(c.url, c.content?.title);
        }
        if (b?.type === 'text' && Array.isArray(b.citations)) {
            for (const c of b.citations as { url?: unknown; title?: unknown }[]) zet(c.url, c.title);
        }
    }
    return [...uit.values()];
}

export async function vraagClaude(opties: {
    agent: AgentNaam | 'marktprijszoeker' | 'bierkenner';
    systeem: string;
    vraag: string;
    internet?: boolean;
    orgId: string;
    userId: string | null;
    /** Leeg bij een bier dat nog geen product is. */
    productId: string | null;
    /** Bij welke ketting de kosten horen. */
    ketting?: string;
}): Promise<ClaudeUitslag> {
    const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
    const berichten: Anthropic.MessageParam[] = [{ role: 'user', content: opties.vraag }];
    const tools: Anthropic.Messages.ToolUnion[] = opties.internet
        ? [
            { type: 'web_search_20260209', name: 'web_search', max_uses: 5 },
            /* Ruim genoeg om een hele productpagina te lezen (eerste test: alleen het menu kwam mee). */
            { type: 'web_fetch_20260209', name: 'web_fetch', max_uses: 5, max_content_tokens: 12000 },
        ]
        : [];
    const alles: unknown[] = [];
    let t = { in: 0, uit: 0, cl: 0, cs: 0 };
    let zoekacties = 0;
    let laatste: Anthropic.Message | null = null;

    try {
        /* pause_turn: de zoektocht liep lang; dezelfde beurt voortzetten (hooguit drie keer). */
        for (let i = 0; i < 4; i++) {
            laatste = await anthropic.messages.create({
                model: PASPOORT_MODEL,
                max_tokens: 6000,
                system: [{ type: 'text', text: opties.systeem, cache_control: { type: 'ephemeral' } }],
                ...(tools.length ? { tools } : {}),
                messages: berichten,
            });
            const u = laatste.usage;
            t = { in: t.in + u.input_tokens, uit: t.uit + u.output_tokens, cl: t.cl + (u.cache_read_input_tokens ?? 0), cs: t.cs + (u.cache_creation_input_tokens ?? 0) };
            zoekacties += u.server_tool_use?.web_search_requests ?? 0;
            alles.push(...laatste.content);
            if (laatste.stop_reason !== 'pause_turn') break;
            berichten.push({ role: 'assistant', content: laatste.content });
        }
    } finally {
        const kosten = kostenCents(t, zoekacties);
        await logAiUsageServer({
            organization_id: opties.orgId,
            user_id: opties.userId,
            action_type: 'other',
            model: PASPOORT_MODEL,
            tokens_input: t.in,
            tokens_output: t.uit,
            tokens_cache_read: t.cl,
            tokens_cache_creation: t.cs,
            cost_eur_cents: kosten,
            metadata: { feature: 'kantoor_paspoort', ketting: opties.ketting ?? 'drank', agent: opties.agent, product_id: opties.productId, zoekacties },
        }).catch(() => { /* nooit de ketting blokkeren */ });
    }

    const tekst = (laatste?.content ?? []).filter((b): b is Anthropic.TextBlock => b.type === 'text').map((b) => b.text).join('');
    return {
        json: haalJson(tekst),
        gezien: verzamelGezien(alles),
        kostenCents: kostenCents(t, zoekacties),
    };
}

/** Zoeken kost los van de tokens: $10 per 1000 zoekacties, ruim 1 eurocent per stuk. Lezen (web_fetch) kost alleen tokens. */
export const CENT_PER_ZOEKACTIE = 1;

function kostenCents(t: { in: number; uit: number; cl: number; cs: number }, zoekacties: number): number {
    return estimateAiCostCents({ model: PASPOORT_MODEL, tokens_input: t.in, tokens_output: t.uit, tokens_cache_read: t.cl, tokens_cache_creation: t.cs }) + zoekacties * CENT_PER_ZOEKACTIE;
}
