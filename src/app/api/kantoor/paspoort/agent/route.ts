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
import { dbBoek, metKlus } from '@/lib/kantoor/hotel/opdrachten';
import { paspoortkeurder, type PaspoortVak } from '@/lib/kantoor/hotel/reviewers';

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
        const svc = createServiceSupabase();
        const { data: product } = await svc.from('winkel_producten').select('naam').eq('id', p.data.productId).eq('organization_id', ik.orgId).maybeSingle();
        /* Op het opdrachtenbord van de Bierkenner: deze agent, dit bier. */
        const uit = await metKlus(dbBoek(svc), { orgId: ik.orgId, kamer: 'bierkenner', wie: p.data.agent, onderwerp: (product?.naam as string | undefined) ?? null },
            () => draaiAgent(svc, { orgId: ik.orgId, userId: ik.userId, productId: p.data.productId, agent: p.data.agent as (typeof AGENTS)[number] }),
            (u) => ({ kostenCents: u.kostenCents }));
        /* Paspoortkeurder (software): keurt het paspoort na elke agent. Alleen een oordeel op het bord; niets verandert. */
        const vakjes = uit.paspoort.vakjes as Record<string, PaspoortVak>;
        const nogOpen = ['alcohol', 'stijl', 'inhoud_cl', 'smaaktekst', 'combinatie', 'cijfervoorstel'].some((k) => (vakjes[k]?.status ?? 'leeg') === 'leeg' && !vakjes[k]?.melding);
        if (nogOpen) return Response.json(uit); // de reviewer keurt pas als alle vier de agents klaar zijn
        const oordeel = paspoortkeurder({ vakjes });
        const keur = await dbBoek(svc).open({ orgId: ik.orgId, kamer: 'bierkenner', wie: 'paspoortkeurder', onderwerp: (product?.naam as string | undefined) ?? null });
        if (oordeel.goed) await keur.klaar();
        else await keur.vast(oordeel.punten[0] ?? 'afgekeurd', { uitkomst: { punten: oordeel.punten } });
        return Response.json(uit);
    } catch (e) {
        return fout(e);
    }
}
