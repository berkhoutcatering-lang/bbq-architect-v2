/**
 * GET  /api/kantoor/paspoort?productId=…   het paspoort (wordt gemaakt als het er nog niet is)
 * POST /api/kantoor/paspoort               jouw klik op één vakje
 *      { productId, key, actie: 'goedkeuren' | 'invullen' | 'leegmaken', waarde? }
 *
 * Alles hier is "door jij". AI schrijft alleen via /agent. Niets gaat naar de
 * winkel; dat doet /naar-winkel, apart en met eerst een proef.
 */
import { z } from 'zod';
import { createServiceSupabase } from '@/lib/supabase-server';
import { haalOfMaakPaspoort, leesProduct, zetDoorJou } from '@/lib/kantoor/paspoort/server';
import { keurGoed, PaspoortFout, VAKJE_KEYS, zetVakje } from '@/lib/kantoor/paspoort/vakjes';
import { fout, wie } from '@/lib/kantoor/paspoort/wie';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(req: Request) {
    const ik = await wie();
    if (ik instanceof Response) return ik;
    const productId = new URL(req.url).searchParams.get('productId') ?? '';
    if (!z.string().uuid().safeParse(productId).success) return Response.json({ error: 'productId ontbreekt' }, { status: 400 });
    try {
        const sb = createServiceSupabase();
        const product = await leesProduct(sb, ik.orgId, productId);
        const paspoort = await haalOfMaakPaspoort(sb, ik.orgId, productId);
        return Response.json({ product: { id: product.id, naam: product.naam, type: product.type, alcohol_pct: product.alcohol_pct }, paspoort });
    } catch (e) {
        return fout(e);
    }
}

const Klik = z.object({
    productId: z.string().uuid(),
    key: z.enum(VAKJE_KEYS as [string, ...string[]]),
    actie: z.enum(['goedkeuren', 'invullen', 'leegmaken']),
    waarde: z.unknown().optional(),
});

/** Wat jij mag invullen, per vakje: de vorm van de waarde. */
function leesWaarde(key: string, w: unknown): unknown {
    if (key === 'alcohol' || key === 'inhoud_cl') {
        const n = typeof w === 'number' ? w : Number(String(w).replace(',', '.'));
        if (!Number.isFinite(n) || n < 0 || n > 300) throw new PaspoortFout('geen geldig getal');
        return Math.round(n * 10) / 10;
    }
    if (key === 'hb_cijfer') {
        const n = typeof w === 'number' ? w : Number(String(w).replace(',', '.'));
        if (!Number.isFinite(n) || n < 1 || n > 10) throw new PaspoortFout('cijfer tussen 1 en 10');
        return Math.round(n * 10) / 10;
    }
    if (key === 'allergenen') {
        const lijst = Array.isArray(w) ? w : String(w ?? '').split(',');
        return lijst.map((s) => String(s).trim()).filter(Boolean);
    }
    if (typeof w !== 'string' || !w.trim()) throw new PaspoortFout('leeg');
    return w.trim().slice(0, 2000);
}

export async function POST(req: Request) {
    const ik = await wie();
    if (ik instanceof Response) return ik;
    const p = Klik.safeParse(await req.json().catch(() => null));
    if (!p.success) return Response.json({ error: 'Ongeldige invoer' }, { status: 400 });
    const { productId, key, actie, waarde } = p.data;
    try {
        const sb = createServiceSupabase();
        const rij = await haalOfMaakPaspoort(sb, ik.orgId, productId);
        let vakjes = rij.vakjes;
        if (actie === 'goedkeuren') vakjes = keurGoed(vakjes, key);
        else if (actie === 'leegmaken') vakjes = zetVakje(vakjes, key, { status: 'leeg', door: 'jij', melding: 'leeggemaakt door jou' });
        else {
            /* Allergenen: een lege lijst (geen allergenen) is ook een antwoord van jou. */
            vakjes = zetVakje(vakjes, key, { status: 'klaar', waarde: leesWaarde(key, waarde), door: 'jij', bron: null });
        }
        const nieuw = await zetDoorJou(sb, ik.orgId, productId, vakjes);
        return Response.json({ paspoort: nieuw });
    } catch (e) {
        return fout(e, e instanceof PaspoortFout ? 422 : 500);
    }
}
