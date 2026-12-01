/**
 * GET /api/public-winkel/{slug}/beschikbaarheid
 * Per artikel dat actief én publiek is: { slug, stand } met stand
 * 'op_voorraad' | 'bijna_op' | 'op' | null (niet bijgehouden). Nooit een
 * aantal (Voorraad aan, V3; docs/voorraad-bouwplan.md §6.2). Plus de
 * voorraadversie en vrij_verloopt_at, zodat de website weet wanneer hij
 * opnieuw moet vragen. Logica in haalBeschikbaarheid (src/lib/winkel/kassa.ts).
 *
 * 60 seconden gecachet; na een voorraadmutatie krijgt de site een
 * ververs-signaal (src/lib/website/verversSignaal.ts). BBQ Architect blijft de
 * poort bij de order: wat op is, weigert de orderroute. Is deze route
 * onbereikbaar, dan verkoopt de site gewoon (een storing is geen uitverkocht).
 */
import { NextResponse, type NextRequest } from 'next/server';
import { checkRateLimit } from '@/lib/rateLimit';
import { ipVan, kassaContext } from '@/lib/winkel/context';
import { haalBeschikbaarheid } from '@/lib/winkel/kassa';

export async function GET(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
    const { slug } = await params;
    const rl = checkRateLimit(`public-winkel-beschikbaarheid:${ipVan(req)}`, 120);
    if (!rl.allowed) {
        return NextResponse.json(
            { ok: false, soort: 'niet-beschikbaar', melding: 'Te veel verzoeken. Probeer het zo opnieuw.' },
            { status: 429, headers: { 'Retry-After': String(rl.resetInSeconds), 'Cache-Control': 'no-store' } },
        );
    }
    if (!/^[a-z0-9-]{1,80}$/.test(slug)) {
        return NextResponse.json({ ok: false, soort: 'niet-beschikbaar', melding: 'Onbekende winkel.' }, { status: 404, headers: { 'Cache-Control': 'no-store' } });
    }
    const uit = await haalBeschikbaarheid(kassaContext(req), slug);
    const cache = uit.status === 200 ? 'public, max-age=0, s-maxage=60, stale-while-revalidate=30' : 'no-store';
    return NextResponse.json(uit.body, { status: uit.status, headers: { 'Cache-Control': cache } });
}
