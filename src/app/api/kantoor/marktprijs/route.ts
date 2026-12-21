/**
 * POST /api/kantoor/marktprijs  { productId }
 * Laat de Marktprijszoeker één bier opzoeken (AI met websearch, ongeveer €0,05).
 * Schrijft niets weg: je krijgt de winkelprijzen, de mediaan en een voorstel
 * volgens de kaart van de Prijsrekenaar terug. Op het opdrachtenbord van
 * Factuur & prijs zie je dat hij liep en wat het kostte.
 */
import { z } from 'zod';
import { createServiceSupabase } from '@/lib/supabase-server';
import { enforceAiCap } from '@/lib/aiCostCap';
import { fout, wie } from '@/lib/kantoor/paspoort/wie';
import { leesProduct, splitsNaam } from '@/lib/kantoor/paspoort/server';
import { dbBoek, metKlus } from '@/lib/kantoor/hotel/opdrachten';
import { kiesPrijs, zoekMarktprijs } from '@/lib/kantoor/ontvangst/marktprijszoeker';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 300;

const Invoer = z.object({ productId: z.string().uuid(), rekenCents: z.number().int().positive().optional() });

export async function POST(req: Request) {
    const ik = await wie();
    if (ik instanceof Response) return ik;
    const p = Invoer.safeParse(await req.json().catch(() => null));
    if (!p.success) return Response.json({ error: 'Ongeldige invoer' }, { status: 400 });
    const cap = await enforceAiCap(ik.orgId, 0.1);
    if (cap) return cap;
    try {
        const svc = createServiceSupabase();
        const product = await leesProduct(svc, ik.orgId, p.data.productId);
        const { brouwerij, naam } = splitsNaam(product);
        const cl = Number((product.kenmerken as { verpakking?: { cl?: number } } | null)?.verpakking?.cl) || null;
        const uit = await metKlus(dbBoek(svc), { orgId: ik.orgId, kamer: 'factuur-prijs', wie: 'marktprijszoeker', onderwerp: product.naam },
            () => zoekMarktprijs({ naam, brouwer: brouwerij, inhoudCl: cl, orgId: ik.orgId, userId: ik.userId, productId: p.data.productId }),
            (u) => ({ kostenCents: u.kostenCents, uitkomst: { winkels: u.prijzen.length, mediaan: u.mediaanCents } }));
        const voorstel = p.data.rekenCents ? kiesPrijs({ marktCents: uit.mediaanCents, rekenCents: p.data.rekenCents }) : null;
        return Response.json({ ...uit, voorstel });
    } catch (e) {
        return fout(e);
    }
}
