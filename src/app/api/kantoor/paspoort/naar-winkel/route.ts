/**
 * POST /api/kantoor/paspoort/naar-winkel  { productId, schrijf }
 * schrijf=false: alleen laten zien wat er in de winkel zou veranderen.
 * schrijf=true: jouw akkoord — dan pas gaan de klare vakjes naar winkel_producten
 * (alcohol, stijl, inhoud, lekker bij, allergenen). Concepten nooit.
 */
import { z } from 'zod';
import { createServiceSupabase } from '@/lib/supabase-server';
import { naarDeWinkel } from '@/lib/kantoor/paspoort/server';
import { fout, wie } from '@/lib/kantoor/paspoort/wie';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const Invoer = z.object({ productId: z.string().uuid(), schrijf: z.boolean() });

export async function POST(req: Request) {
    const ik = await wie();
    if (ik instanceof Response) return ik;
    const p = Invoer.safeParse(await req.json().catch(() => null));
    if (!p.success) return Response.json({ error: 'Ongeldige invoer' }, { status: 400 });
    try {
        const wijzigingen = await naarDeWinkel(createServiceSupabase(), ik.orgId, p.data.productId, p.data.schrijf);
        return Response.json({ wijzigingen, geschreven: p.data.schrijf });
    } catch (e) {
        return fout(e);
    }
}
