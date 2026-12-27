import { NextRequest, NextResponse } from 'next/server';
import JSZip from 'jszip';
import { createServerSupabase } from '@/lib/supabase-server';
import { nakijken, pakketPeriode, samenvatting, type Pakket, type PakketBon, type PakketVraag } from '@/lib/boekhouderPakket';
import { laadPakket, zelfdePeriode } from '@/lib/boekhouderPakketLaden';
import { generateBoekhouderPdf } from '@/lib/boekhouderPdf';
import { maakMaandstaat, type DagstaatMin } from '@/lib/omzetMaandstaat';
import { maandstaatPdf } from '@/lib/omzetMaandstaatPdf';

export const runtime = 'nodejs';
export const maxDuration = 60;

/**
 * POST /api/boekhouder/pakket
 *
 * Maakt het pakket voor de boekhouder en vergrendelt de periode.
 * Body: { month: "JJJJ-MM" } of { quarter: "JJJJ-Q1" } of { year: JJJJ }, met format: 'zip' voor alles in één bestand.
 *
 * De inhoud komt uit `laadPakket`, dezelfde als in de mail (./email). Is de periode al vergrendeld, dan wordt
 * alleen het bestand opnieuw gemaakt; het vastgelegde pakket verandert niet. Haalde de eigenaar een maand van slot
 * (../afsluiten), dan staat het pakket weer op concept. Opnieuw vastleggen vervangt de cijfers van toen en zet alles weer
 * op slot. Dat gebeurt alleen als de eigenaar het vraagt met opnieuw_vastleggen: true; anders volgt een 409 met de cijfers
 * van toen en nu, en verandert er niets.
 */

/** Vertaal data-URL naar Buffer voor in de zip. */
function dataUrlToBuffer(dataUrl: string): { ext: string; buf: Buffer } | null {
  const m = /^data:([a-z0-9+/-]+);base64,(.+)$/i.exec(dataUrl);
  if (!m) return null;
  const ext = m[1].includes('jpeg') ? 'jpg' : ['png', 'pdf', 'webp'].find((e) => m[1].includes(e)) ?? 'bin';
  return { ext, buf: Buffer.from(m[2], 'base64') };
}

/** De cijfers die bij het vastleggen in de rij komen. Verandert er één, dan is het een ander pakket. */
const CIJFERS = ['bonnen_count', 'facturen_count', 'total_purchases_eur', 'total_sales_eur', 'btw_voorbelasting_eur', 'btw_verschuldigd_eur', 'btw_af_te_dragen_eur'] as const;
type Cijfers = Record<(typeof CIJFERS)[number], number>;

const safeFilename = (s: string) => s.replace(/[^a-zA-Z0-9_.-]/g, '_').slice(0, 60);

function leesmij(p: Pakket, orgNaam: string, metFoto: number): string {
  const { pdf, periode } = p, jaren = pdf.retentie_jaar ?? 7, nu = new Date(pdf.generated_at), punten = nakijken(p);
  return [
    `BOEKHOUDER-PAKKET — ${periode.label}`,
    `Organisatie: ${orgNaam}`,
    `Periode: ${periode.start} t/m ${periode.eind}`,
    `Gemaakt op: ${pdf.generated_at}`,
    '',
    'INHOUD',
    `  ${pdf.bestandsnaam}: btw-overzicht, inkoopbonnen, facturen en kassa`,
    `  ${p.csv_naam}: dezelfde regels om in te lezen`,
    metFoto ? `  bonnen/: foto's van ${metFoto} van de ${pdf.bonnen.length} bonnen, per kostensoort` : "  Er zitten geen foto's van bonnen in dit pakket.",
    '',
    'SAMENVATTING',
    ...samenvatting(p).map(([k, v]) => `  ${k}: ${v}`),
    ...(punten.length ? ['', 'NOG NAKIJKEN', ...punten.map((z) => `  ${z}`)] : []),
    '',
    `BEWAREN tot ${new Date(nu.getFullYear() + jaren, nu.getMonth(), nu.getDate()).toLocaleDateString('nl-NL')} (Art. 52 AWR, ${jaren} jaar)`,
    '',
    'De bedragen komen uit de bonnen, facturen en kassa in BBQ Architect.',
  ].join('\n');
}

export async function POST(req: NextRequest) {
  try {
    const supabase = await createServerSupabase();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: 'Niet ingelogd' }, { status: 401 });

    const body = await req.json() as PakketVraag & { format?: 'json' | 'zip'; opnieuw_vastleggen?: boolean };
    const period = pakketPeriode(body);
    if (!period) return NextResponse.json({ error: 'Kies een maand, kwartaal of jaar.' }, { status: 400 });
    const wantZip = body.format === 'zip';

    const { data: memberships } = await supabase
      .from('organization_members')
      .select('organization_id, role')
      .eq('user_id', user.id)
      .eq('status', 'active')
      .limit(1);
    const orgId = memberships?.[0]?.organization_id;
    if (!orgId) return NextResponse.json({ error: 'Geen organisatie' }, { status: 403 });

    const geladen = await laadPakket(supabase, orgId, period, { metFotos: wantZip });
    if (geladen.ok === false) return NextResponse.json({ error: geladen.error }, { status: 500 });
    if (geladen.blokkade) return NextResponse.json({ error: geladen.blokkade }, { status: 400 });
    const { pakket, bonnen, factuurIds, kassa } = geladen;
    const { pdf, totalen, csv, csv_naam } = pakket, { rubrieken } = pdf;
    const { base64: pdfBase64, filename: pdfFilename } = generateBoekhouderPdf(pdf);

    const { data: existing, error: bestaandFout } = await supabase.from('boekhouder_pakketten').select(`id, status, locked_at, ${CIJFERS.join(', ')}`)
      .eq('organization_id', orgId).match(zelfdePeriode(period)).limit(1);
    if (bestaandFout) return NextResponse.json({ error: bestaandFout.message }, { status: 500 });
    const eerder = (existing as unknown as ({ id: number; status: string; locked_at: string | null } & Cijfers)[] | null)?.[0];
    let pakketId = eerder?.id;
    const isRegenerate = !!eerder && ['locked', 'sent'].includes(eerder.status);
    const cijfers: Cijfers = {
      bonnen_count: bonnen.length, facturen_count: pdf.facturen.length,
      total_purchases_eur: totalen.inkoop, total_sales_eur: totalen.verkoop,
      btw_voorbelasting_eur: rubrieken.rubriek_5b, btw_verschuldigd_eur: rubrieken.rubriek_5a, btw_af_te_dragen_eur: rubrieken.saldo,
    };
    /** Al eerder vastgelegd, maar er kwam daarna nog iets bij of af. */
    const gewijzigd = !!eerder && (isRegenerate || !!eerder.locked_at) && CIJFERS.some((k) => Math.abs(Number(eerder[k]) - cijfers[k]) > 0.005);

    /* Een concept dat nog nooit vastgelegd is, heeft geen cijfers van toen. */
    if (eerder?.locked_at && !isRegenerate) {
      const mag = memberships?.[0]?.role === 'Admin';
      if (!mag || body.opnieuw_vastleggen !== true) return NextResponse.json({
        error: `Het pakket voor ${period.label} was al vastgelegd en is daarna van slot gehaald. Er is nu niets vastgelegd. ${gewijzigd ? 'De cijfers zijn intussen anders dan toen.' : 'De cijfers zijn nog hetzelfde als toen.'} ${mag ? 'Leg je het opnieuw vast, dan gaat deze periode weer op slot en gelden de cijfers van nu.' : 'Alleen de eigenaar kan het opnieuw vastleggen.'}`,
        al_vastgelegd: { toen: Object.fromEntries(CIJFERS.map((k) => [k, Number(eerder[k])])), nu: cijfers, mag },
      }, { status: 409 });
    }

    if (!isRegenerate) {
      /* Eerst vergrendelen, dan pas het pakket vastleggen: mislukt er iets, dan kan het gewoon opnieuw. */
      const slot = { locked_at: new Date().toISOString(), locked_by_user_id: user.id };
      if (bonnen.length) {
        const { error } = await supabase.from('bonnen').update({ ...slot, ai_classify_status: 'verified' }).in('id', bonnen.map((b) => b.id)).eq('organization_id', orgId);
        if (error) return NextResponse.json({ error: `Bonnen vergrendelen lukt niet: ${error.message}` }, { status: 500 });
      }
      if (factuurIds.length) {
        const { error } = await supabase.from('facturen').update(slot).in('id', factuurIds).eq('organization_id', orgId);
        if (error) return NextResponse.json({ error: `Facturen vergrendelen lukt niet: ${error.message}` }, { status: 500 });
      }
      const rij = {
        organization_id: orgId,
        period_type: period.type, period_year: period.jaar, period_month: period.maand ?? null, period_quarter: period.kwartaal ?? null,
        ...cijfers,
        voorraadwaarde_eur: Math.round(pdf.voorraadwaarde_eur * 100) / 100,
        /* Wat eerder verstuurd is, was het pakket met de oude cijfers. */
        delivery_method: 'download', sent_at: null, sent_to_email: null, status: 'locked', ...slot,
      };
      const { data: vast, error } = pakketId
        ? await supabase.from('boekhouder_pakketten').update(rij).eq('id', pakketId).select('id').single()
        : await supabase.from('boekhouder_pakketten').insert(rij).select('id').single();
      if (error || !vast) return NextResponse.json({ error: error?.message || 'Pakket opslaan lukt niet' }, { status: 500 });
      pakketId = vast.id;
    }

    const fotos = bonnen.map((b) => (b.image_url ? dataUrlToBuffer(b.image_url) : null));
    const metFoto = fotos.filter(Boolean).length;
    let zipDataUrl: string | null = null;
    if (wantZip) {
      const zip = new JSZip();
      zip.file(pdfFilename, pdfBase64, { base64: true });
      zip.file(csv_naam, csv);
      if (period.type === 'maand' && period.maand != null) {
        const { data: dagstaten } = await supabase.from('toonbank_dagstaten')
          .select('bedrijfsdag,status,pin_toonbank_cents,contant_geteld_cents,contant_verschil_cents,pin_verschil_cents,goedgekeurd_at')
          .eq('organization_id', orgId).gte('bedrijfsdag', period.start).lte('bedrijfsdag', period.eind);
        const { data: uitsluitingen } = await supabase.from('btw_kassa_uitsluitingen').select('datum')
          .eq('organization_id', orgId).gte('datum', period.start).lte('datum', period.eind);
        const staat = maakMaandstaat(period.jaar, period.maand, kassa, (dagstaten ?? []) as DagstaatMin[],
          new Set((uitsluitingen ?? []).map((u) => String(u.datum))));
        const { data: instellingen } = await supabase.from('settings').select('bedrijfsnaam').eq('organization_id', orgId).maybeSingle();
        const maandPdf = maandstaatPdf(staat, (instellingen as { bedrijfsnaam?: string } | null)?.bedrijfsnaam ?? '');
        zip.file(maandPdf.filename, maandPdf.base64, { base64: true });
      }
      zip.file('README.txt', leesmij(pakket, pdf.org_name, metFoto));
      bonnen.forEach((b: PakketBon, i) => {
        const foto = fotos[i];
        if (!foto) return;
        const naam = safeFilename(`${(b.datum || '').slice(0, 10)}_${b.id}_${pdf.bonnen[i].totaal.toFixed(2)}EUR_${pdf.bonnen[i].leverancier_naam}`);
        zip.file(`bonnen/${safeFilename(b.rgs_code || 'ongesorteerd')}/${naam}.${foto.ext}`, foto.buf);
      });
      const zipBuffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 6 } });
      zipDataUrl = 'data:application/zip;base64,' + zipBuffer.toString('base64');
    }

    return NextResponse.json({
      ok: true,
      pakket_id: pakketId,
      regenerated: isRegenerate,
      /* Lag het al eerder vast en is dat nu vervangen? */
      opnieuw_vastgelegd: !!eerder?.locked_at && !isRegenerate,
      gewijzigd,
      period_label: period.label,
      period_type: period.type,
      bonnen_count: bonnen.length,
      facturen_count: pdf.facturen.length,
      kilometers_count: pdf.kilometers?.ritten.length ?? 0,
      bonnen_with_image: metFoto,
      btw_voorbelasting: rubrieken.rubriek_5b,
      btw_verschuldigd: rubrieken.rubriek_5a,
      btw_af_te_dragen: rubrieken.saldo,
      voorraadwaarde: pdf.voorraadwaarde_eur,
      csv_data_url: 'data:text/csv;charset=utf-8;base64,' + Buffer.from(csv, 'utf-8').toString('base64'),
      csv_filename: csv_naam,
      pdf_data_url: 'data:application/pdf;base64,' + pdfBase64,
      pdf_filename: pdfFilename,
      zip_data_url: zipDataUrl,
      zip_filename: `boekhouding-${period.bestand}.zip`,
    });
  } catch (err) {
    console.error('[boekhouder/pakket]', err);
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Onbekende fout' }, { status: 500 });
  }
}

/**
 * GET /api/boekhouder/pakket               de eerder gemaakte pakketten
 * GET /api/boekhouder/pakket?month=JJJJ-MM  (of quarter, year) wat er in dat pakket komt; legt niets vast
 */
export async function GET(req: NextRequest) {
  try {
    const supabase = await createServerSupabase();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: 'Niet ingelogd' }, { status: 401 });

    const { data: memberships } = await supabase
      .from('organization_members')
      .select('organization_id')
      .eq('user_id', user.id)
      .eq('status', 'active')
      .limit(1);
    const orgId = memberships?.[0]?.organization_id;
    if (!orgId) return NextResponse.json({ error: 'Geen organisatie' }, { status: 403 });

    const vraag = req.nextUrl.searchParams;
    if (['month', 'quarter', 'year'].some((k) => vraag.has(k))) {
      const period = pakketPeriode({ month: vraag.get('month') ?? undefined, quarter: vraag.get('quarter') ?? undefined, year: Number(vraag.get('year')) || undefined });
      if (!period) return NextResponse.json({ error: 'Kies een maand, kwartaal of jaar.' }, { status: 400 });
      const geladen = await laadPakket(supabase, orgId, period);
      if (geladen.ok === false) return NextResponse.json({ error: geladen.error }, { status: 500 });
      return NextResponse.json({ voorbeeld: { regels: samenvatting(geladen.pakket), nakijken: nakijken(geladen.pakket), blokkade: geladen.blokkade, btw_open: geladen.btw_open } });
    }

    const { data } = await supabase
      .from('boekhouder_pakketten')
      .select('*')
      .eq('organization_id', orgId)
      .order('period_year', { ascending: false })
      .order('period_month', { ascending: false })
      .limit(24);

    return NextResponse.json({ pakketten: data || [] });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Onbekende fout' }, { status: 500 });
  }
}
