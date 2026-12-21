/**
 * TIJDELIJK — proefknop LEES-05 v2 (plek in plaats van bewijstekst). Zie src/lib/kantoor/dossier/plek.ts.
 * Onder /api/cron/ omdat dat pad geen inlog vraagt; toegang via magProefknop. Productie: altijd 404.
 * Eén aanroep per document. Leest settings en leveranciers (alleen lezen); schrijft alleen de kostenregel in ai_usage.
 */
import { createHash } from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';
import Anthropic from '@anthropic-ai/sdk';
import { createClient } from '@supabase/supabase-js';
import { estimateAiCostEur } from '@/lib/aiCost';
import { magProefknop, PROEF_MODEL, PROEF_PLAFOND_CENT } from '@/lib/kantoor/dossier/proefknop';
import { keurPlek, koppel, plekOpdracht } from '@/lib/kantoor/dossier/plek';

export const dynamic = 'force-dynamic';
const ORG = '3f6f7bfd-4f0d-407e-b505-7c6ab0c2c879';
const MAX_UIT = 3000;

export async function GET(req: NextRequest) {
    if (!magProefknop(process.env as never, req.nextUrl.searchParams.get('sleutel'))) return new NextResponse('Not found', { status: 404 });
    const doc = process.env.KANTOOR_PROEF_TEKST!.replace(/\\f/g, '\f').replace(/\\n/g, '\n');
    const kenmerk = `LEES-05-v2-${createHash('sha256').update(doc).digest('hex').slice(0, 16)}`;
    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });

    const { count, error } = await sb.from('ai_usage').select('id', { count: 'exact', head: true }).eq('organization_id', ORG).contains('metadata', { proef: kenmerk });
    if (error) return NextResponse.json({ gedaan: false, reden: 'kon niet nagaan of de proef al gedraaid heeft' }, { status: 500 });
    if ((count ?? 0) > 0) return NextResponse.json({ gedaan: false, reden: 'dit document is al een keer gelezen' }, { status: 409 });

    const [{ data: inst }, { data: lev }] = await Promise.all([
        sb.from('settings').select('kvk, btw_nummer, iban').eq('organization_id', ORG).maybeSingle(),
        sb.from('leveranciers').select('id, naam').eq('organization_id', ORG).is('archived_at', null),
    ]);

    const ai = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, maxRetries: 0, timeout: 120_000 });
    let antwoord = '', stop: string | null = null, tin = 0, tout = 0, fout: string | null = null;
    try {
        const r = await ai.messages.create({ model: PROEF_MODEL, max_tokens: MAX_UIT, temperature: 0, messages: [{ role: 'user', content: plekOpdracht(doc) }] });
        tin = r.usage.input_tokens; tout = r.usage.output_tokens; stop = r.stop_reason;
        antwoord = r.content.map((c) => (c.type === 'text' ? c.text : '')).join('');
    } catch (e) { fout = e instanceof Error ? e.message : 'onbekende fout'; }
    const kostenEur = estimateAiCostEur({ model: PROEF_MODEL, tokens_input: tin, tokens_output: tout });
    await sb.from('ai_usage').insert({ organization_id: ORG, action_type: 'other', model: PROEF_MODEL, tokens_input: tin, tokens_output: tout,
        cost_eur_cents: Math.ceil(kostenEur * 100), metadata: { proef: kenmerk, kosten_eur: kostenEur, fout, stop } });

    const keuring = fout ? null : keurPlek(doc, antwoord);
    const leverancier = keuring ? koppel({ kvk: keuring.kop.kvk as string | null, btwNummer: keuring.kop.btwNummer as string | null, iban: keuring.kop.iban as string | null },
        (lev ?? []).map((l) => ({ id: String(l.id), naam: l.naam as string })), { kvk: inst?.kvk ?? null, btw: inst?.btw_nummer ?? null, iban: inst?.iban ?? null }) : null;
    return NextResponse.json({ gedaan: true, kenmerk, model: PROEF_MODEL, tokens_in: tin, tokens_uit: tout, stop, fout,
        kosten_eurocent: Math.round(kostenEur * 10000) / 100, boven_plafond: kostenEur * 100 > PROEF_PLAFOND_CENT,
        leverancier, keuring, ruw_antwoord: antwoord });
}
