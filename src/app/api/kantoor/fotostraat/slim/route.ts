/**
 * POST { id }: laat de Fotokijker en de Beeldkeurder naar één foto kijken.
 * Dit kost geld en gebeurt alleen als Mathijs op de knop drukt, nooit vanzelf.
 */
import { z } from 'zod';
import { isAiCapBlocked } from '@/lib/aiCostCap';
import { kamerClaude } from '@/lib/kantoor/kamers/claude';
import { wie } from '@/lib/kantoor/paspoort/wie';
import { fotoAntwoord } from '@/lib/kantoor/fotostraat/antwoord';
import { verbeterFoto } from '@/lib/kantoor/fotostraat/slim';
import { createServiceSupabase } from '@/lib/supabase-server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 300;

const Invoer = z.object({ id: z.uuid() });

export async function POST(req: Request) {
    const ik = await wie();
    if (ik instanceof Response) return ik;
    const p = Invoer.safeParse(await req.json().catch(() => null));
    if (!p.success) return Response.json({ error: 'Ongeldige invoer' }, { status: 400 });
    const claude = (agent: string) => kamerClaude({ orgId: ik.orgId, userId: ik.userId, kamer: 'beeld', agent });
    return fotoAntwoord(() => verbeterFoto(createServiceSupabase(), ik.orgId, p.data.id, {
        kijker: claude('fotokijker'), keurder: claude('beeldkeurder'), mag: async (eur) => !(await isAiCapBlocked(ik.orgId, eur)),
    }));
}
