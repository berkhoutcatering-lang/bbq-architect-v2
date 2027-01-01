/**
 * POST /api/onderhoud/melding — Mathijs kiest bij een melding.
 *
 *   { id, actie: 'bekeken' | 'opgelost' }        status bijwerken
 *   { id, actie: 'bouwen', issueUrl? }           Reparatiebouwer: issue klaargezet
 *   { id, actie: 'door', totEur }                noodrem: vandaag door tot dit bedrag
 *
 * Alleen voor Admin. Verandert niets buiten onderhoud_meldingen.
 */
import { NextRequest, NextResponse } from 'next/server';
import { createServiceSupabase } from '@/lib/supabase-server';
import { stam } from '@/lib/onderhoud/bundel';
import { onderhoudGebruiker } from '@/lib/onderhoud/toegang';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
    if (!(await onderhoudGebruiker())) return NextResponse.json({ error: 'Geen toegang' }, { status: 403 });
    const b = (await req.json().catch(() => null)) as { id?: string; actie?: string; totEur?: number; issueUrl?: string } | null;
    if (!b?.id || !/^[0-9a-f-]{36}$/i.test(b.id)) return NextResponse.json({ error: 'id ontbreekt' }, { status: 400 });

    const nu = new Date().toISOString();
    let wijziging: Record<string, unknown>;
    if (b.actie === 'bekeken' || b.actie === 'opgelost') wijziging = { status: b.actie };
    else if (b.actie === 'bouwen') wijziging = { status: 'bouwen', issue_url: typeof b.issueUrl === 'string' && b.issueUrl.startsWith('https://github.com/') ? b.issueUrl : null };
    else if (b.actie === 'door' && typeof b.totEur === 'number' && b.totEur > 0 && b.totEur <= 100) wijziging = { status: 'door', door_tot_eur: b.totEur };
    else return NextResponse.json({ error: 'Onbekende actie' }, { status: 400 });

    const svc = createServiceSupabase();
    /* Dezelfde storing van eerdere ochtenden gaat mee: op het scherm is dat één kaart. */
    let ids = [b.id];
    const { data: deze } = await svc.from('onderhoud_meldingen').select('id, soort, sleutel, taak').eq('id', b.id).maybeSingle();
    if (deze) {
        const { data: zelfde } = await svc.from('onderhoud_meldingen').select('id, soort, sleutel, taak').eq('soort', deze.soort).eq('taak', deze.taak).in('status', ['nieuw', 'bekeken', 'bouwen']);
        ids = [...new Set([b.id, ...(zelfde ?? []).filter((m) => stam(m) === stam(deze)).map((m) => m.id as string)])];
    }
    const { error } = await svc.from('onderhoud_meldingen').update({ ...wijziging, updated_at: nu }).in('id', ids);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true });
}
