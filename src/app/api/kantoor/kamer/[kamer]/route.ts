/**
 * POST /api/kantoor/kamer/:kamer  { ai?: boolean }
 * Draait de software-klussen van één fase-2-kamer, op jouw klik.
 * Leest alleen; elk resultaat is een concept. Niets wordt verstuurd,
 * besteld of ingediend. AI alleen met { ai: true } (de Weekrapporteur).
 */
import { z } from 'zod';
import { createServiceSupabase } from '@/lib/supabase-server';
import { enforceAiCap } from '@/lib/aiCostCap';
import { fout, wie } from '@/lib/kantoor/paspoort/wie';
import { dbBoek, metKlus } from '@/lib/kantoor/hotel/opdrachten';
import { kamerClaude } from '@/lib/kantoor/kamers/claude';
import { draaiBestellen, draaiCijfers, draaiKeuken } from '@/lib/kantoor/kamers/server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 120;

const Invoer = z.object({ ai: z.boolean().optional() });
const KAMERS = ['cijfers', 'bestellen', 'keuken'] as const;

export async function POST(req: Request, ctx: { params: Promise<{ kamer: string }> }) {
    const ik = await wie();
    if (ik instanceof Response) return ik;
    const { kamer } = await ctx.params;
    if (!(KAMERS as readonly string[]).includes(kamer)) return Response.json({ error: 'Deze kamer draait nog niet op een klik' }, { status: 404 });
    const p = Invoer.safeParse(await req.json().catch(() => ({})));
    if (!p.success) return Response.json({ error: 'Ongeldige invoer' }, { status: 400 });
    try {
        const svc = createServiceSupabase();
        const boek = dbBoek(svc);
        const nu = new Date();
        if (kamer === 'cijfers') {
            if (p.data.ai) {
                const cap = await enforceAiCap(ik.orgId, 0.02);
                if (cap) return cap;
            }
            const vraag = p.data.ai ? kamerClaude({ orgId: ik.orgId, userId: ik.userId, kamer: 'cijfers', agent: 'weekrapporteur' }) : undefined;
            const uit = await metKlus(boek, { orgId: ik.orgId, kamer: 'cijfers', wie: 'weekrapporteur', onderwerp: 'Weekrapport' },
                () => draaiCijfers(svc, ik.orgId, nu, { vraag }),
                (u) => ({ kostenCents: u.kostenCents, uitkomst: { week: u.week.week, goed: u.oordeel.goed } }));
            return Response.json(uit);
        }
        if (kamer === 'bestellen') {
            const uit = await metKlus(boek, { orgId: ik.orgId, kamer: 'bestellen', wie: 'bestelvoorsteller', onderwerp: 'Bestelvoorstel' },
                () => draaiBestellen(svc, ik.orgId),
                (u) => ({ kostenCents: 0, uitkomst: { leveranciers: u.bestellingen.length } }));
            return Response.json(uit);
        }
        const uit = await metKlus(boek, { orgId: ik.orgId, kamer: 'keuken', wie: 'haccp-herinnering', onderwerp: 'HACCP vandaag' },
            async () => draaiKeuken(nu),
            (u) => ({ kostenCents: 0, uitkomst: { taken: u.haccp.length } }));
        return Response.json(uit);
    } catch (e) {
        return fout(e);
    }
}
