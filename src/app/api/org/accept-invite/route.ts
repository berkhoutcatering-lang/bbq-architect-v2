import { NextResponse, type NextRequest } from 'next/server';
import { ONBOARDING_COOKIE } from '@/lib/opstartCache';
import { createServerSupabase, createServiceSupabase } from '@/lib/supabase-server';

export async function POST(request: NextRequest) {
  try {
    const authSb = await createServerSupabase();
    const { data: { user } } = await authSb.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: 'Niet ingelogd' }, { status: 401 });
    }

    const { token } = await request.json();
    if (!token) {
      return NextResponse.json({ error: 'Token is verplicht' }, { status: 400 });
    }

    const sb = createServiceSupabase();

    // Find invitation
    const { data: invite, error: invErr } = await sb
      .from('invitations')
      .select('*')
      .eq('token', token)
      .is('accepted_at', null)
      .single();

    if (invErr || !invite) {
      return NextResponse.json({ error: 'Uitnodiging niet gevonden of al gebruikt' }, { status: 404 });
    }

    if (new Date(invite.expires_at) < new Date()) {
      return NextResponse.json({ error: 'Uitnodiging is verlopen' }, { status: 410 });
    }

    // Alleen voor wie hij bedoeld is. De link kan doorgestuurd zijn.
    const adres = (e: unknown) => String(e ?? '').trim().toLowerCase();
    if (!adres(user.email) || adres(user.email) !== adres(invite.email)) {
      return NextResponse.json({ error: 'Deze uitnodiging is voor een ander e-mailadres. Log in met het adres waarop je bent uitgenodigd.' }, { status: 403 });
    }

    // Wie alleen telt wordt geen lid: geen rij bij de leden, geen organisatie in het profiel. Alleen het recht om te tellen.
    if (invite.role === 'Teller') {
      const { error } = await sb.rpc('kantoor_teller_erbij', { p_org: invite.organization_id, p_user: user.id, p_door: invite.invited_by, p_sinds: invite.created_at });
      if (error?.code === '23505') return NextResponse.json({ error: 'Je bent al lid. Vraag de eigenaar of je mag tellen.' }, { status: 409 });
      if (error?.code === '42501') return NextResponse.json({ error: 'Deze uitnodiging geldt niet meer. Vraag een nieuwe.' }, { status: 410 });
      if (error) {
        console.error('Teller erbij:', error.message);
        return NextResponse.json({ error: 'Dit lukt nu nog niet. De uitnodiging blijft geldig, probeer het later nog eens.' }, { status: 503 });
      }
      // Deze en elke andere open uitnodiging om hier te tellen zijn nu gebruikt: er blijft geen tweede link rondslingeren.
      await sb.from('invitations').update({ accepted_at: new Date().toISOString() }).eq('organization_id', invite.organization_id).in('email', [invite.email, adres(invite.email)]).eq('role', 'Teller').is('accepted_at', null);
      // Was hij eerder lid, dan staat dat vinkje er nog en wijst de proxy hem niet naar het tellen.
      const antwoord = NextResponse.json({ success: true, teller: true });
      antwoord.cookies.delete(ONBOARDING_COOKIE);
      return antwoord;
    }

    // Create membership
    const { error: memberErr } = await sb
      .from('organization_members')
      .insert({
        organization_id: invite.organization_id,
        user_id: user.id,
        role: invite.role,
        status: 'active',
        invited_by: invite.invited_by,
      });

    if (memberErr) {
      if (memberErr.code === '23505') {
        return NextResponse.json({ error: 'Je bent al lid van deze organisatie' }, { status: 409 });
      }
      return NextResponse.json({ error: memberErr.message }, { status: 500 });
    }

    // Mark invitation as accepted
    await sb
      .from('invitations')
      .update({ accepted_at: new Date().toISOString() })
      .eq('id', invite.id);

    // Update profile with org
    await sb
      .from('profiles')
      .update({ organization_id: invite.organization_id })
      .eq('user_id', user.id);

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error('Accept invite error:', err);
    return NextResponse.json({ error: 'Server error' }, { status: 500 });
  }
}
