/**
 * GET /api/kantoor/ruimte/:kamer — wat er in een kamer te zien is. Alleen lezen.
 * Bierkenner en Onderhoud lezen tabellen die niet voor de browser zijn, en Factuur
 * toont leveranciers en bedragen: alleen de eigenaar (Admin) krijgt die, en altijd alleen zijn eigen organisatie. Het
 * logboek gaat over de hele app en is er alleen voor wie het onderhoud doet.
 * Ontvangst zoekt met de serversleutel alleen op welke tellijst proef is.
 */
import { toonbankLid } from '@/app/verkoop/toonbank/_lib/lid';
import { isBladkamer } from '@/lib/kantoor/kamerblad/blokken';
import { laadBlad, laadKlant } from '@/lib/kantoor/kamerblad/laden';
import { onderhoudGebruiker } from '@/lib/onderhoud/toegang';
import { createServiceSupabase } from '@/lib/supabase-server';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET(_req: Request, ctx: { params: Promise<{ kamer: string }> }) {
    const { kamer } = await ctx.params;
    const { supabase: sb, orgId, isAdmin } = await toonbankLid();
    if (!orgId) return Response.json({ error: 'unauthorized' }, { status: 401 });
    const kop = { headers: { 'Cache-Control': 'private, no-store' } };
    const nu = new Date();
    try {
        if (kamer === 'klant') return Response.json(await laadKlant(sb, orgId, nu), kop);
        if (!isBladkamer(kamer)) return Response.json({ error: 'Onbekende kamer' }, { status: 404 });
        const achterSlot = kamer === 'bierkenner' || kamer === 'factuur' ? isAdmin : kamer === 'onderhoud' ? !!(await onderhoudGebruiker()) : null;
        if (achterSlot === false) return Response.json({ error: 'Geen toegang' }, { status: 403 });
        return Response.json({ blokken: await laadBlad(kamer, { sb, svc: achterSlot || kamer === 'ontvangst' ? createServiceSupabase() : null, orgId, nu }) }, kop);
    } catch (e) {
        console.error(`[kamer ${kamer}]`, e instanceof Error ? e.message : e);
        return Response.json({ error: 'Niet te lezen' }, { status: 500 });
    }
}
