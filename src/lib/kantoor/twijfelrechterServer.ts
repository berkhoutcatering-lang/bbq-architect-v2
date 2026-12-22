/**
 * Twijfelrechter — de ene AI-aanroep (server). Eén poging, geen herhaling.
 * Kosten gaan naar ai_usage met metadata.ketting = 'twijfel', zodat de
 * Kostenteller (chat 1) ze per ketting kan tellen.
 */
import 'server-only';
import Anthropic from '@anthropic-ai/sdk';
import { checkAiCostCapServer, logAiUsageServer } from '@/lib/aiUsageServer';
import { estimateAiCostCents } from '@/lib/aiCost';
import { MAX_MAILS, MODEL, SYSTEEM, bouwVraag, leesAntwoord, type Twijfelmail, type Voorstel } from './twijfelrechter';

export interface Uitspraak { voorstellen: Voorstel[]; costCents: number; tokens?: { in: number; uit: number }; fout?: string }

export async function vraagTwijfelrechter(orgId: string, mails: Twijfelmail[]): Promise<Uitspraak> {
    const deel = mails.slice(0, MAX_MAILS);
    if (deel.length === 0) return { voorstellen: [], costCents: 0 };

    const cap = await checkAiCostCapServer(orgId);
    if (!cap.allowed && cap.reason === 'over_cap') return { voorstellen: [], costCents: 0, fout: 'AI-budget van deze maand is op' };
    if (!process.env.ANTHROPIC_API_KEY) return { voorstellen: [], costCents: 0, fout: 'geen ANTHROPIC_API_KEY' };

    const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, maxRetries: 0 });
    let antwoord: Anthropic.Messages.Message;
    try {
        antwoord = await client.messages.create({
            model: MODEL,
            max_tokens: 1200,
            system: SYSTEEM,
            messages: [{ role: 'user', content: bouwVraag(deel) }],
        });
    } catch (e) {
        return { voorstellen: [], costCents: 0, fout: `Twijfelrechter niet bereikbaar: ${(e instanceof Error ? e.message : 'onbekend').slice(0, 160)}` };
    }

    const u = antwoord.usage;
    const costCents = estimateAiCostCents({
        model: MODEL,
        tokens_input: u.input_tokens ?? 0,
        tokens_output: u.output_tokens ?? 0,
        tokens_cache_read: u.cache_read_input_tokens ?? 0,
        tokens_cache_creation: u.cache_creation_input_tokens ?? 0,
    });
    void logAiUsageServer({
        organization_id: orgId, action_type: 'other', model: MODEL,
        tokens_input: u.input_tokens ?? 0, tokens_output: u.output_tokens ?? 0,
        tokens_cache_read: u.cache_read_input_tokens ?? 0, tokens_cache_creation: u.cache_creation_input_tokens ?? 0,
        cost_eur_cents: costCents, metadata: { feature: 'kantoor_twijfelrechter', ketting: 'twijfel', mails: deel.length },
    });

    const tekst = antwoord.content.filter((b): b is Anthropic.TextBlock => b.type === 'text').map((b) => b.text).join('');
    const voorstellen = leesAntwoord(tekst, deel.map((m) => m.id));
    const tokens = { in: u.input_tokens ?? 0, uit: u.output_tokens ?? 0 };
    return voorstellen.length === 0
        ? { voorstellen, costCents, tokens, fout: 'antwoord van de Twijfelrechter niet leesbaar' }
        : { voorstellen, costCents, tokens };
}
