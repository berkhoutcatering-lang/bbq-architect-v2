// GET/POST /api/scherm/stand — wat er op dit keukenscherm staat; POST zet het (tik op het scherm zelf).
import { NextResponse } from 'next/server';
import { createServiceSupabase } from '@/lib/supabase-server';
import { StandSchema, isSchermSleutel } from '@/lib/souschef/scherm';
import { schermVanSleutel, standVoorScherm, zetStand } from '@/lib/souschef/schermServer';

export const runtime = 'nodejs';
const GEEN_CACHE = { 'Cache-Control': 'no-store' };

async function vindScherm(req: Request) {
    const sleutel = req.headers.get('x-scherm-sleutel');
    if (!isSchermSleutel(sleutel)) return null;
    const svc = createServiceSupabase();
    const scherm = await schermVanSleutel(svc, sleutel);
    return scherm ? { svc, scherm } : null;
}

export async function GET(req: Request) {
    const v = await vindScherm(req);
    if (!v) return NextResponse.json({ error: 'Onbekend scherm.' }, { status: 401, headers: GEEN_CACHE });
    const { svc, scherm } = v;
    if (!scherm.organization_id) return NextResponse.json({ status: 'wacht', tot: scherm.koppelcode_tot }, { headers: GEEN_CACHE });
    await svc.from('schermen').update({ laatst_gezien_at: new Date().toISOString() }).eq('id', scherm.id);
    try {
        return NextResponse.json(await standVoorScherm(svc, { ...scherm, organization_id: scherm.organization_id }, new Date()), { headers: GEEN_CACHE });
    } catch (e) {
        console.error('[scherm/stand]', e);
        return NextResponse.json({ error: 'Lezen lukte niet.' }, { status: 500, headers: GEEN_CACHE });
    }
}

export async function POST(req: Request) {
    const v = await vindScherm(req);
    if (!v || !v.scherm.organization_id) return NextResponse.json({ error: 'Onbekend scherm.' }, { status: 401, headers: GEEN_CACHE });
    const p = StandSchema.safeParse(await req.json().catch(() => null));
    if (!p.success) return NextResponse.json({ error: 'Ongeldige stand.' }, { status: 400, headers: GEEN_CACHE });
    const scherm = { ...v.scherm, organization_id: v.scherm.organization_id };
    try {
        await zetStand(v.svc, scherm, p.data, 'scherm');
        return NextResponse.json(await standVoorScherm(v.svc, scherm, new Date()), { headers: GEEN_CACHE });
    } catch (e) {
        console.error('[scherm/stand]', e);
        return NextResponse.json({ error: 'Opslaan lukte niet.' }, { status: 500, headers: GEEN_CACHE });
    }
}
