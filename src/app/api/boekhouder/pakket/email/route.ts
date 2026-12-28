import { NextRequest, NextResponse } from 'next/server';
import { Resend } from 'resend';
import { createServerSupabase, createServiceSupabase } from '@/lib/supabase-server';
import { pakketMail, pakketPeriode, type PakketPeriode, type PakketVraag } from '@/lib/boekhouderPakket';
import { laadPakket, zelfdePeriode } from '@/lib/boekhouderPakketLaden';
import { generateBoekhouderPdf } from '@/lib/boekhouderPdf';

export const runtime = 'nodejs';
export const maxDuration = 60;

/**
 * POST /api/boekhouder/pakket/email
 *
 * Mailt het pakket naar de boekhouder: precies dezelfde PDF en CSV als de download (../route), want allebei
 * komen ze uit `laadPakket`. Daarna staat bij het pakket wanneer en naar wie het verstuurd is.
 *
 * Body: { month } of { quarter } of { year }, met to?, cc? en message?
 */
type Vraag = PakketVraag & { to?: string; cc?: string; message?: string };

const isValidEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);

export async function POST(req: NextRequest) {
  try {
    const apiKey = process.env.RESEND_API_KEY;
    if (!apiKey) return NextResponse.json({ error: 'RESEND_API_KEY niet geconfigureerd' }, { status: 500 });

    const supabase = await createServerSupabase();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: 'Niet ingelogd' }, { status: 401 });

    const body = await req.json() as Vraag;
    const periode = pakketPeriode(body);
    if (!periode) return NextResponse.json({ error: 'Kies een maand, kwartaal of jaar.' }, { status: 400 });
    const to = String(body.to ?? '').trim(), cc = String(body.cc ?? '').trim();
    if (to && !isValidEmail(to)) return NextResponse.json({ error: 'Ongeldig email-adres' }, { status: 400 });
    if (cc && !isValidEmail(cc)) return NextResponse.json({ error: 'Ongeldig cc email-adres' }, { status: 400 });

    // Re-authorize inside action — middleware-only zou een CVE zijn
    const { data: memberships } = await supabase
      .from('organization_members')
      .select('organization_id, role')
      .eq('user_id', user.id)
      .eq('status', 'active')
      .limit(1);
    const orgId = memberships?.[0]?.organization_id;
    const role = memberships?.[0]?.role;
    if (!orgId) return NextResponse.json({ error: 'Geen organisatie' }, { status: 403 });
    if (role !== 'Admin' && role !== 'Pitmaster') {
      return NextResponse.json({ error: 'Alleen Admin of Pitmaster mag boekhouder-pakketten versturen' }, { status: 403 });
    }

    const geladen = await laadPakket(supabase, orgId, periode);
    if (geladen.ok === false) return NextResponse.json({ error: geladen.error }, { status: 500 });
    if (geladen.blokkade) return NextResponse.json({ error: geladen.blokkade }, { status: 400 });
    const { pakket } = geladen, ontvanger = to || geladen.boekhouder_email;
    if (!ontvanger) return NextResponse.json({ error: 'Er is nog geen e-mailadres van je boekhouder ingesteld.' }, { status: 400 });

    const { base64, filename } = generateBoekhouderPdf(pakket.pdf);
    const mail = pakketMail(pakket, { bericht: String(body.message ?? '') });
    const { error } = await new Resend(apiKey).emails.send({
      from: process.env.RESEND_FROM_EMAIL || 'BBQ Architect <onboarding@resend.dev>',
      to: [ontvanger],
      cc: cc ? [cc] : undefined,
      replyTo: user.email || undefined,
      subject: mail.onderwerp, html: mail.html, text: mail.tekst,
      attachments: [
        { filename, content: base64 },
        { filename: pakket.csv_naam, content: Buffer.from(pakket.csv, 'utf-8').toString('base64') },
      ],
    });
    if (error) return NextResponse.json({ error: error.message || 'De mail is niet verstuurd' }, { status: 500 });

    /* Een vergrendeld pakket mag niemand via de app wijzigen, en dat blijft zo. Alleen "verstuurd op" komt er
       hier bij, met de serversleutel; de rol is hierboven gecontroleerd. De mail is al weg: lukt vastleggen
       niet, dan is dat geen reden om "mislukt" te zeggen. */
    const vastgelegd = await legVast(orgId, periode, ontvanger);

    return NextResponse.json({
      ok: true,
      sent_to: ontvanger,
      vastgelegd,
      period_label: periode.label,
      bonnen_count: pakket.pdf.bonnen.length,
      facturen_count: pakket.pdf.facturen.length,
      btw_af_te_dragen: pakket.pdf.rubrieken.saldo,
    });
  } catch (err) {
    console.error('[boekhouder/pakket/email]', err);
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Onbekende fout' }, { status: 500 });
  }
}

async function legVast(orgId: string, periode: PakketPeriode, ontvanger: string): Promise<boolean> {
  try {
    const { data, error } = await createServiceSupabase().from('boekhouder_pakketten')
      .update({ sent_at: new Date().toISOString(), sent_to_email: ontvanger, delivery_method: 'email' })
      /* Een pakket dat weer open staat heeft nog de oude cijfers: daar hoort deze mail niet bij. */
      .eq('organization_id', orgId).match(zelfdePeriode(periode)).in('status', ['locked', 'sent']).select('id');
    if (error) throw new Error(error.message);
    return data.length > 0;
  } catch (err) {
    console.error('[boekhouder/pakket/email] vastleggen mislukt', err);
    return false;
  }
}
