/**
 * De buitenkant van levering.ts: Gmail, de pdf-lezer, de kostenrem en de ene AI-aanroep.
 */
import 'server-only';
import Anthropic from '@anthropic-ai/sdk';
import type { SupabaseClient } from '@supabase/supabase-js';
import { checkAiCostCapServer } from '@/lib/aiUsageServer';
import { leesFeiten, vindMailBijlage } from '@/lib/mail/bericht';
import { maakGmail, type Gmail } from '@/lib/mail/gmailApi';
import { boekKosten, controleerNoodrem, NoodremFout, prijsClaude } from '@/lib/onderhoud/kosten';
import { extractPdfPageLines } from '@/lib/server/pdfTextLayer';
import { gmailToegang } from '@/lib/souschef/gmailServer';
import { MailWeg, type Bestand, type Hulp } from './levering';
import { plekOpdracht } from './plek';

/** Het model waarmee de lezer is getest. Een ander model is een nieuwe proef. */
export const LEVERING_MODEL = 'claude-haiku-4-5';
const MAX_TOKENS = 6000;
const MAX_BYTES = 10_000_000;
const MAX_BIJLAGEN = 20;
/** Rem per kalendermaand op het lezen van facturen, los van het AI-budget van de app (dat staat op onbeperkt). */
export const MAAND_EUR = 5;

/** Alle bijlagen van een mail. Een bestand dat te groot of weg is komt terug zonder inhoud, zodat het opvalt; bij te groot staat dat erbij. */
export async function mailBijlagen(gmail: Gmail, gmailId: string): Promise<Bestand[]> {
    const bericht = await gmail.haalVol(gmailId);
    if (!bericht) throw new MailWeg();
    const lijst = leesFeiten(bericht).bijlagen;
    if (lijst.length > MAX_BIJLAGEN) throw new Error('te veel bijlagen in één mail');
    const uit: Bestand[] = [];
    for (const b of lijst) {
        const vind = vindMailBijlage(bericht, b.deel);
        const bytes = vind ? await gmail.bijlage(gmailId, vind.sleutel) : null;
        uit.push({ naam: b.naam, mime: vind?.soort ?? b.soort, bytes: bytes && bytes.length <= MAX_BYTES ? bytes : null, ...(bytes && bytes.length > MAX_BYTES ? { teGroot: true } : {}) });
    }
    return uit;
}

/** null = mag. Is de kostenteller niet te lezen, dan gooit dit een fout: dan lezen we niet. */
export async function magBetaaldLezen(svc: SupabaseClient, orgId: string, nu = new Date()): Promise<string | null> {
    if (!process.env.ANTHROPIC_API_KEY) return 'geen sleutel voor de AI';
    if (!(await checkAiCostCapServer(orgId)).allowed) return 'het AI-budget van deze maand is op';
    const maand = nu.toISOString().slice(0, 7);
    const { data, error } = await svc.from('ai_usage').select('cost_eur_cents, metadata').eq('organization_id', orgId).eq('ketting', 'levering').gte('created_at', `${maand}-01T00:00:00Z`).limit(1000);
    if (error) throw new Error(`Kostenteller: ${error.message}`);
    if ((data ?? []).reduce((s, r) => s + Number((r.metadata as { kosten_eur?: number } | null)?.kosten_eur ?? Number(r.cost_eur_cents) / 100), 0) >= MAAND_EUR) return 'het leesgeld van deze maand is op';
    try { await controleerNoodrem(svc, 'levering', nu); }
    catch (e) { if (e instanceof NoodremFout) return e.message; throw e; }
    return null;
}

/** LEES-05: één aanroep, geen herhaling. */
export async function leesMetAi(svc: SupabaseClient, orgId: string, doc: string) {
    const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, maxRetries: 0, timeout: 90_000 });
    let r: Anthropic.Message;
    try { r = await client.messages.create({ model: LEVERING_MODEL, max_tokens: MAX_TOKENS, messages: [{ role: 'user', content: plekOpdracht(doc) }] }); }
    catch (e) {
        /* Een antwoord met een foutcode is niet berekend (400 is ook: het tegoed is op). Zonder code (tijd op, verbinding weg) weten we het niet. */
        const status = (e as { status?: number }).status;
        return { fout: status ? `de AI gaf fout ${status}` : 'geen antwoord van de AI', gratis: status !== undefined };
    }
    const u = r.usage;
    const eur = prijsClaude(r.model, u);
    await boekKosten(svc, {
        orgId, ketting: 'levering', klus: 'LEES-05', model: r.model, eur, tokensIn: u.input_tokens, tokensUit: u.output_tokens,
        cacheLezen: u.cache_read_input_tokens ?? 0, cacheSchrijven: u.cache_creation_input_tokens ?? 0,
    });
    return {
        antwoord: r.content.filter((b): b is Anthropic.TextBlock => b.type === 'text').map((b) => b.text).join('\n'),
        kostenCents: Math.round(eur * 10_000) / 100,
        afgekapt: r.stop_reason !== 'end_turn',
    };
}

export function maakHulp(svc: SupabaseClient): Hulp {
    const postbussen = new Map<string, Promise<Gmail>>();
    const postbus = (userId: string, orgId: string) => {
        const sleutel = `${userId}|${orgId}`;
        const p = postbussen.get(sleutel) ?? gmailToegang(svc, userId, orgId).then((t) => {
            if (t.ok === false) throw new Error(`Gmail: ${t.reden}`);
            return maakGmail(t.token);
        });
        postbussen.set(sleutel, p);
        return p;
    };
    return {
        haalBijlagen: async (m) => mailBijlagen(await postbus(m.user_id, m.organization_id!), m.gmail_id),
        leesPaginas: async (pdf) => (await extractPdfPageLines(pdf, undefined, undefined, { regelsSamen: true }))?.map((p) => p.lines) ?? null,
        magLezen: (orgId) => magBetaaldLezen(svc, orgId),
        leesAi: (orgId, doc) => leesMetAi(svc, orgId, doc),
    };
}
