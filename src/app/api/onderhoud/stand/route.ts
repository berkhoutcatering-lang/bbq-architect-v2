/**
 * GET /api/onderhoud/stand — de samenvatting van het onderhoud, voor het
 * ochtendlijstje (chat 2) en het kantoorscherm (chat 7). Alleen voor Admin.
 */
import { NextResponse } from 'next/server';
import { createServiceSupabase } from '@/lib/supabase-server';
import { onderhoudGebruiker } from '@/lib/onderhoud/toegang';
import { onderhoudSamenvatting } from '@/lib/onderhoud/server';

export const dynamic = 'force-dynamic';

export async function GET() {
    if (!(await onderhoudGebruiker())) return NextResponse.json({ error: 'Geen toegang' }, { status: 403 });
    return NextResponse.json(await onderhoudSamenvatting(createServiceSupabase()));
}
