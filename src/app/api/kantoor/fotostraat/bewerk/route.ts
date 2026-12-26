/** POST { fotoId, dag, productId, heic }: bewerkt een geüploade foto (software, geen AI) en legt hem klaar om te kiezen. */
import { z } from 'zod';
import { wie } from '@/lib/kantoor/paspoort/wie';
import { fotoAntwoord } from '@/lib/kantoor/fotostraat/antwoord';
import { verwerkUpload } from '@/lib/kantoor/fotostraat/opslag';
import { createServiceSupabase } from '@/lib/supabase-server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 120;

const Invoer = z.object({ fotoId: z.uuid(), dag: z.iso.date(), productId: z.uuid(), heic: z.boolean() });

export async function POST(req: Request) {
    const ik = await wie();
    if (ik instanceof Response) return ik;
    const p = Invoer.safeParse(await req.json().catch(() => null));
    if (!p.success) return Response.json({ error: 'Ongeldige invoer' }, { status: 400 });
    return fotoAntwoord(() => verwerkUpload(createServiceSupabase(), ik.orgId, p.data));
}
