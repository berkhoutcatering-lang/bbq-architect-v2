/**
 * POST /api/kantoor/paspoort/agent  { productId, agent }
 * Laat één agent (feitenzoeker, smaakschrijver, combinatiemaker, cijfervoorsteller)
 * draaien op één paspoort. Levert alleen concepten; vakjes die jij op klaar zette
 * en jouw eigen vakjes slaat hij over.
 */
import { z } from 'zod';
import { createServiceSupabase } from '@/lib/supabase-server';
import { enforceAiCap } from '@/lib/aiCostCap';
import { AGENTS } from '@/lib/kantoor/paspoort/agents';
import { draaiAgent } from '@/lib/kantoor/paspoort/server';
import { fout, wie } from '@/lib/kantoor/paspoort/wie';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 300;

const Invoer = z.object({ productId: z.string().uuid(), agent: z.enum(AGENTS as [string, ...string[]]) });

export async function POST(req: Request) {
    const ik = await wie();
    if (ik instanceof Response) return ik;
    const p = Invoer.safeParse(await req.json().catch(() => null));
    if (!p.success) return Response.json({ error: 'Ongeldige invoer' }, { status: 400 });
    const cap = await enforceAiCap(ik.orgId, p.data.agent === 'feitenzoeker' ? 0.1 : 0.03);
    if (cap) return cap;
    try {
        const uit = await draaiAgent(createServiceSupabase(), { orgId: ik.orgId, userId: ik.userId, productId: p.data.productId, agent: p.data.agent as (typeof AGENTS)[number] });
        return Response.json(uit);
    } catch (e) {
        return fout(e);
    }
}
