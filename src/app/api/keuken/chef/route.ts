/**
 * POST { vraag, product_id?, tegenlezen? }: één vraag aan de chef.
 * Kost alleen geld als de chef aan staat en Mathijs op de knop drukt. Leest onder zijn eigen rechten.
 */
import { z } from 'zod';
import { chefAan, chefRem } from '@/lib/chef/rem';
import { stelVraag } from '@/lib/chef/stel';
import { kamerClaude } from '@/lib/kantoor/kamers/claude';
import { wie } from '@/lib/kantoor/paspoort/wie';
import { createServerSupabase, createServiceSupabase } from '@/lib/supabase-server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 180;

const Invoer = z.object({ vraag: z.string().trim().min(3).max(1500), product_id: z.uuid().nullish(), tegenlezen: z.boolean().optional() });

export async function POST(req: Request) {
    const ik = await wie();
    if (ik instanceof Response) return ik;
    const p = Invoer.safeParse(await req.json().catch(() => null));
    if (!p.success) return Response.json({ error: 'Schrijf je vraag in een paar woorden, hooguit 1500 tekens.' }, { status: 400 });
    try {
        return Response.json(await stelVraag(await createServerSupabase(), ik.orgId, {
            vraag: p.data.vraag, productId: p.data.product_id, tegenlezen: p.data.tegenlezen,
            claude: chefAan() ? kamerClaude({ orgId: ik.orgId, userId: ik.userId, kamer: 'keuken', agent: 'chef' }) : null,
            rem: (eur) => chefRem(createServiceSupabase(), ik.orgId, eur),
        }));
    } catch (e) {
        console.error('[chef]', e instanceof Error ? e.message : e);
        return Response.json({ error: 'Dat lukte niet. Probeer het nog eens.' }, { status: 500 });
    }
}
