import { NextResponse, type NextRequest } from 'next/server';
import { createServerSupabase, createServiceSupabase } from '@/lib/supabase-server';
import { isActiefLid } from '@/lib/actiefLid';

/* Alleen een lid van de organisatie van deze template. Een gedeelde template (zonder organisatie): elk lid.
   Geeft het antwoord als het niet mag, anders de client om mee verder te gaan. */
async function slot(id: string) {
  const authSb = await createServerSupabase();
  const { data: { user } } = await authSb.auth.getUser();
  if (!user) return { nee: NextResponse.json({ error: 'Niet ingelogd' }, { status: 401 }) };
  const sb = createServiceSupabase();
  const { data: van } = await sb.from('pdf_templates').select('organization_id').eq('id', id).maybeSingle();
  if (!van) return { nee: NextResponse.json({ error: 'Template niet gevonden' }, { status: 404 }) };
  if (!(await isActiefLid(authSb, user, van.organization_id as string | null))) return { nee: NextResponse.json({ error: 'Geen toegang tot deze template' }, { status: 403 }) };
  return { sb };
}

// GET — Single template
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const { nee, sb } = await slot(id);
  if (nee) return nee;

  const { data: template, error } = await sb
    .from('pdf_templates')
    .select('*')
    .eq('id', id)
    .single();

  if (error || !template) return NextResponse.json({ error: 'Template niet gevonden' }, { status: 404 });

  return NextResponse.json({ template });
}

// PUT — Update template
export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const { nee, sb } = await slot(id);
  if (nee) return nee;

  const body = await request.json();
  const { name, blocks, pageSettings, isDefault } = body;

  // If setting as default, unset existing defaults
  if (isDefault) {
    const { data: current } = await sb.from('pdf_templates').select('document_type, organization_id').eq('id', id).single();
    if (current) {
      let unsetQuery = sb
        .from('pdf_templates')
        .update({ is_default: false })
        .eq('document_type', current.document_type)
        .eq('is_default', true)
        .neq('id', id);

      if (current.organization_id) {
        unsetQuery = unsetQuery.eq('organization_id', current.organization_id);
      } else {
        unsetQuery = unsetQuery.is('organization_id', null);
      }
      await unsetQuery;
    }
  }

  const update: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (name !== undefined) update.name = name;
  if (blocks !== undefined) update.blocks = blocks;
  if (pageSettings !== undefined) update.page_settings = pageSettings;
  if (isDefault !== undefined) update.is_default = isDefault;

  // Increment version
  const { data: prev } = await sb.from('pdf_templates').select('version').eq('id', id).single();
  update.version = (prev?.version || 0) + 1;

  const { error } = await sb.from('pdf_templates').update(update).eq('id', id);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  return NextResponse.json({ success: true });
}

// DELETE — Delete template
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const { nee, sb } = await slot(id);
  if (nee) return nee;

  const { error } = await sb.from('pdf_templates').delete().eq('id', id);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  return NextResponse.json({ success: true });
}
