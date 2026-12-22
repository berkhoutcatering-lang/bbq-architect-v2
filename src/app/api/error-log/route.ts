import { NextResponse, type NextRequest } from 'next/server';
import { createServiceSupabase } from '@/lib/supabase-server';
import { withTenantAuth } from '@/lib/withTenantAuth';
import { foutRij } from '@/lib/meten/meten';

/**
 * POST — een foutmelding uit de browser bewaren in error_logs.
 * Body: { message, stack?, page?, test? }. Alleen voor wie is ingelogd.
 */
export const POST = withTenantAuth(async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null) as { test?: unknown } | null;
  const test = body?.test === true || process.env.VERCEL_ENV !== 'production';
  const rij = foutRij(body, request.headers.get('user-agent'), test);
  if (!rij) return NextResponse.json({ error: 'message is verplicht' }, { status: 400 });

  const { error } = await createServiceSupabase().from('error_logs').insert(rij);
  if (error) {
    /* Hier ging het maanden stil mis: laat het in de Vercel-logs zien. */
    console.error('[error-log] bewaren mislukt:', error.message);
    return NextResponse.json({ error: 'Bewaren mislukt' }, { status: 500 });
  }
  return NextResponse.json({ success: true });
});
