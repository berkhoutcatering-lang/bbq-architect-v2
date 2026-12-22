import { NextResponse, type NextRequest } from 'next/server';
import { createServiceSupabase } from '@/lib/supabase-server';
import { withTenantAuth } from '@/lib/withTenantAuth';

// POST — Log a page visit or action
export const POST = withTenantAuth(async function POST(request: NextRequest, ctx) {
  const body = await request.json();
  const { action, page, metadata } = body;

  if (!action) {
    return NextResponse.json({ error: 'action is verplicht' }, { status: 400 });
  }

  /* Testbezoeken lopen mee onder dezelfde login; het merkje houdt ze uit elkaar. */
  const test = body.test === true || process.env.VERCEL_ENV !== 'production';

  const sb = createServiceSupabase();

  const { error } = await sb.from('activity_log').insert({
    organization_id: ctx.orgId,
    user_id: ctx.userId,
    action,
    page: page || null,
    metadata: { ...(metadata || {}), ...(test ? { test: true } : {}) },
  });
  if (error) console.error('[activity] bewaren mislukt:', error.message);

  return NextResponse.json({ success: true });
});
