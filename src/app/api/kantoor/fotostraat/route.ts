/**
 * Fotostraat. GET: de foto's en de producten. POST { productId, heic }: een
 * uploadlink voor één foto in de map van de eigen organisatie; de telefoon
 * stuurt de foto daar rechtstreeks heen, niet door deze route.
 */
import { z } from 'zod';
import { wie } from '@/lib/kantoor/paspoort/wie';
import { gebruikteRuimte, laadFotos, laadProducten, startUpload } from '@/lib/kantoor/fotostraat/opslag';
import { fotoAntwoord } from '@/lib/kantoor/fotostraat/antwoord';
import { createServiceSupabase } from '@/lib/supabase-server';

export const dynamic = 'force-dynamic';

export async function GET() {
    const ik = await wie();
    if (ik instanceof Response) return ik;
    return fotoAntwoord(async () => {
        const svc = createServiceSupabase();
        const [fotos, producten, bytes] = await Promise.all([laadFotos(svc, ik.orgId), laadProducten(svc, ik.orgId), gebruikteRuimte(svc, ik.orgId)]);
        return { fotos, producten, bytes };
    });
}

const Invoer = z.object({ productId: z.uuid(), heic: z.boolean() });

export async function POST(req: Request) {
    const ik = await wie();
    if (ik instanceof Response) return ik;
    const p = Invoer.safeParse(await req.json().catch(() => null));
    if (!p.success) return Response.json({ error: 'Kies eerst een product.' }, { status: 400 });
    return fotoAntwoord(() => startUpload(createServiceSupabase(), ik.orgId, p.data));
}
