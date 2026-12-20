/**
 * POST /api/kantoor/keuze — jouw A, B of C op het ochtendlijstje.
 * Body: { id: keuze-uuid, letter: 'A' | 'B' | 'C' }
 */
import { NextRequest, NextResponse } from 'next/server';
import { withTenantAuth, type TenantAuthCtx } from '@/lib/withTenantAuth';
import { createServiceSupabase } from '@/lib/supabase-server';
import { kies } from '@/lib/kantoor/ochtendlijst';

export const runtime = 'nodejs';

export const POST = withTenantAuth(async (req: NextRequest, { orgId }: TenantAuthCtx) => {
    const body = (await req.json().catch(() => null)) as { id?: unknown; letter?: unknown } | null;
    const id = typeof body?.id === 'string' ? body.id : null;
    const letter = body?.letter === 'A' || body?.letter === 'B' || body?.letter === 'C' ? body.letter : null;
    if (!id || !letter) return NextResponse.json({ error: 'id en letter (A, B of C) nodig' }, { status: 400 });
    const r = await kies(createServiceSupabase(), orgId, id, letter);
    if ('fout' in r) return NextResponse.json({ error: r.fout }, { status: 400 });
    return NextResponse.json(r);
});
