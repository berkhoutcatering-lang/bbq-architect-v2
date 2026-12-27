/** POST { id, keuze }: welke versie is het? Zet niets op de site. */
import { z } from 'zod';
import { wie } from '@/lib/kantoor/paspoort/wie';
import { fotoAntwoord } from '@/lib/kantoor/fotostraat/antwoord';
import { kiesFoto } from '@/lib/kantoor/fotostraat/opslag';
import { createServiceSupabase } from '@/lib/supabase-server';

export const dynamic = 'force-dynamic';

const Invoer = z.object({ id: z.uuid(), keuze: z.enum(['na', 'voor', 'geen']) });

export async function POST(req: Request) {
    const ik = await wie();
    if (ik instanceof Response) return ik;
    const p = Invoer.safeParse(await req.json().catch(() => null));
    if (!p.success) return Response.json({ error: 'Ongeldige invoer' }, { status: 400 });
    return fotoAntwoord(async () => { await kiesFoto(createServiceSupabase(), ik.orgId, p.data.id, p.data.keuze); return { ok: true }; });
}
