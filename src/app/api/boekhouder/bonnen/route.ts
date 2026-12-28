import { NextRequest, NextResponse } from 'next/server';
import { createServerSupabase } from '@/lib/supabase-server';
import { kostensoortOpen, PRIVE } from '@/lib/bonnenNakijken';
import { ALLEEN_EIGENAAR, waaromVast } from '@/lib/dal/afgesloten';
import { RGS_BY_CODE } from '@/lib/rgsCategories';

export const runtime = 'nodejs';

/**
 * GET  /api/boekhouder/bonnen?month=YYYY-MM&status=alle|pending|twijfel|auto
 *      List bonnen voor de boekhouder-stapel met RGS-info join.
 *
 * PATCH /api/boekhouder/bonnen
 *      Body: { id, action: 'accept'|'mark_twijfel'|'set_category'|'link_leverancier',
 *              rgs_code?, event_id?, leverancier_naam? }
 *      Update categorie + status. Locked bonnen worden geweigerd. Een bon die al voor de btw
 *      bevestigd is wijzigt alleen de eigenaar, en niemand meer als zijn periode dicht is. Alleen een
 *      kostensoort die nog open staat mag dan in een vastgezet kwartaal nog ingevuld worden.
 *      Een leverancier koppelen raakt de btw niet: dat mag altijd, zolang de bon niet op slot zit.
 *      mark_twijfel haalt de bevestiging voor de btw eraf (`opnieuw_nakijken` in het antwoord).
 *      link_leverancier: zoekt-of-maakt een leverancierskaart op de naam
 *      van de factuur (bon.winkel) en koppelt die aan de bon.
 */

/** Wacht nog op een kostensoort. Een bon die al voor de btw bevestigd is slaat het classificeren over, dus die telt hier niet mee. */
const wacht = (b: { voorbelasting_bevestigd: boolean; ai_classify_status: string | null }) => !b.voorbelasting_bevestigd && (!b.ai_classify_status || b.ai_classify_status === 'pending');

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

    const monthParam = req.nextUrl.searchParams.get('month'); // YYYY-MM
    const rangeParam = req.nextUrl.searchParams.get('range'); // 'last3' | 'month'
    const statusFilter = req.nextUrl.searchParams.get('status') || 'alle';

    // Join op leverancier werkt; event-FK is mogelijk nog niet in schema-cache
    // (pre-migration). We doen events daarom in een aparte query en joinen in JS.
    let query = supabase
      .from('bonnen')
      .select(`
        id, datum, totaal_bedrag, netto_bedrag, btw_laag_bedrag, btw_hoog_bedrag,
        notities, categorie, image_url, file_path, winkel, status, processed_at,
        leverancier_id, event_id, rgs_code, rgs_category_label,
        ai_classify_status, ai_classify_confidence, ai_classify_reasoning,
        classified_at, locked_at, voorbelasting_bevestigd,
        leverancier:leverancier_id (id, naam, type)
      `)
      .eq('organization_id', orgId)
      .order('datum', { ascending: false })
      .limit(500);

    if (rangeParam === 'last3') {
      /* Laatste 3 maanden inclusief huidige: bv. vandaag 8 juni → vanaf 1 april.
         Dekt scenario: bon van 10 apr wordt vandaag gescand, moet zichtbaar
         blijven in boekhouder zonder dat Sam handmatig maand moet kiezen. */
      const now = new Date();
      const start = new Date(now.getFullYear(), now.getMonth() - 2, 1);
      const startStr = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}-01`;
      query = query.gte('datum', startStr);
    } else if (monthParam && /^\d{4}-\d{2}$/.test(monthParam)) {
      const [yyyy, mm] = monthParam.split('-');
      const start = `${yyyy}-${mm}-01`;
      const nextMonth = Number(mm) === 12
        ? `${Number(yyyy) + 1}-01-01`
        : `${yyyy}-${String(Number(mm) + 1).padStart(2, '0')}-01`;
      query = query.gte('datum', start).lt('datum', nextMonth);
    }

    if (statusFilter === 'pending') {
      /* Was .is(null).or(eq.pending): dat is "leeg EN wachtend" en gaf dus
         nooit een bon terug. Dezelfde regel als `wacht` hierboven. */
      query = query.eq('voorbelasting_bevestigd', false).or('ai_classify_status.is.null,ai_classify_status.eq.pending');
    } else if (statusFilter === 'twijfel') {
      query = query.eq('ai_classify_status', 'twijfel');
    } else if (statusFilter === 'auto') {
      query = query.in('ai_classify_status', ['auto_accepted', 'verified']);
    }

    const { data, error } = await query;
    if (error) {
      // Detecteer "kolom bestaat niet" — gebruiker moet migratie draaien
      const msg = error.message || '';
      if (msg.includes('column') && (msg.includes('does not exist') || msg.includes('rgs_code'))) {
        return NextResponse.json({
          error: 'Migration nog niet gedraaid',
          hint: 'Run supabase/migrations/20260511130000_boekhouder_pakket.sql via Supabase Studio',
        }, { status: 503 });
      }
      return NextResponse.json({ error: msg }, { status: 500 });
    }

    // Events apart ophalen (FK-relatie mogelijk nog niet in schema-cache)
    const eventIds = Array.from(new Set((data || []).map((b: any) => b.event_id).filter((id: any) => typeof id === 'number')));
    const eventsById = new Map<number, any>();
    if (eventIds.length > 0) {
      const { data: evs } = await supabase
        .from('events')
        .select('id, name, date, guests')
        .in('id', eventIds);
      (evs || []).forEach((e: any) => eventsById.set(e.id, e));
    }

    // Verrijk elke rij met RGS-meta uit constants + event-info
    const enriched = (data || []).map((b: any) => {
      const cat = b.rgs_code ? RGS_BY_CODE[b.rgs_code] : null;
      const event = b.event_id ? eventsById.get(b.event_id) : null;
      // Leveranciersnaam: gekoppelde kaart wint, anders de naam zoals de
      // scanner 'm van de factuur las (winkel). Zo staat er nooit
      // "(geen leverancier)" terwijl de naam gewoon op de factuur staat.
      const lev = Array.isArray(b.leverancier) ? (b.leverancier[0] || null) : (b.leverancier || null);
      return {
        ...b,
        leverancier: lev,
        leverancier_naam: lev?.naam || b.winkel || null,
        leverancier_gekoppeld: !!lev,
        heeft_bestand: !!(b.file_path || b.image_url),
        event,
        rgs_kind: cat?.kind || null,
        rgs_btw_default: cat?.btw_default || null,
        rgs_hint: cat?.hint || null,
      };
    });

    // Tellingen voor de UI-strip
    const counts = {
      total: enriched.length,
      pending: enriched.filter(wacht).length,
      auto_accepted: enriched.filter((b: any) => b.ai_classify_status === 'auto_accepted').length,
      manual: enriched.filter((b: any) => b.ai_classify_status === 'manual').length,
      twijfel: enriched.filter((b: any) => b.ai_classify_status === 'twijfel').length,
      verified: enriched.filter((b: any) => b.ai_classify_status === 'verified').length,
      locked: enriched.filter((b: any) => !!b.locked_at).length,
    };

    return NextResponse.json({ counts, rows: enriched });
  } catch (err: any) {
    console.error('[boekhouder/bonnen GET]', err);
    return NextResponse.json({ error: err?.message || 'Onbekende fout' }, { status: 500 });
  }
}

interface PatchBody {
  id: number;
  action: 'accept' | 'mark_twijfel' | 'set_category' | 'link_leverancier';
  rgs_code?: string;
  event_id?: number | null;
  notes?: string;
  /** link_leverancier: naam om te koppelen; default = bon.winkel (naam van de factuur) */
  leverancier_naam?: string;
}

export async function PATCH(req: NextRequest) {
  try {
    const supabase = await createServerSupabase();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: 'Niet ingelogd' }, { status: 401 });

    const body = await req.json() as PatchBody;
    if (!body.id || !body.action) {
      return NextResponse.json({ error: 'id + action verplicht' }, { status: 400 });
    }

    const { data: memberships } = await supabase
      .from('organization_members')
      .select('organization_id, role')
      .eq('user_id', user.id)
      .eq('status', 'active')
      .limit(1);
    const orgId = memberships?.[0]?.organization_id;
    if (!orgId) return NextResponse.json({ error: 'Geen organisatie' }, { status: 403 });

    // Eerst checken of bon niet vergrendeld is
    const { data: bonRow } = await supabase
      .from('bonnen')
      .select('id, datum, locked_at, rgs_code, ai_classify_status, winkel, leverancier_id, voorbelasting_bevestigd')
      .eq('id', body.id)
      .eq('organization_id', orgId)
      .single();
    if (!bonRow) return NextResponse.json({ error: 'Bon niet gevonden' }, { status: 404 });
    if (bonRow.locked_at) return NextResponse.json({ error: 'Bon is vergrendeld in een maandpakket' }, { status: 409 });
    /* Van of naar privé verandert hoeveel btw terugkomt. */
    const wisseltPrive = body.action === 'set_category' && (body.rgs_code === PRIVE) !== (bonRow.rgs_code === PRIVE);
    /* Een leverancier koppelen verandert niets aan wat de eigenaar bevestigde. */
    if (bonRow.voorbelasting_bevestigd && body.action !== 'link_leverancier') {
      if (memberships?.[0]?.role !== 'Admin') return NextResponse.json({ error: ALLEEN_EIGENAAR }, { status: 403 });
      /* Een open kostensoort invullen raakt de btw niet, en zonder kan het boekhouderspakket nooit meer. Een dichte maand kan gewoon weer open. */
      const invullen = kostensoortOpen(bonRow) && (body.action === 'accept' || (body.action === 'set_category' && !wisseltPrive));
      const vast = await waaromVast(supabase, orgId, bonRow);
      if (vast && !(vast.soort === 'kwartaal' && invullen)) return NextResponse.json({ error: vast.fout }, { status: vast.status });
    }

    const updates: Record<string, unknown> = {
      classified_at: new Date().toISOString(),
      classified_by_user_id: user.id,
    };

    // Eén status voor cateraar én boekhouder: het Bonnenkistje leest bonnen.status,
    // dus die schrijven we hier mee (bevestigd / twijfel) — anders staat een bon
    // in de boekhouder op "verified" en in het kistje nog op "wachtend".
    if (body.action === 'accept') {
      // Accepteer huidige AI-suggestie en mark als verified
      if (!bonRow.rgs_code) return NextResponse.json({ error: 'Geen AI-suggestie om te accepteren' }, { status: 400 });
      updates.ai_classify_status = 'verified';
      updates.status = 'bevestigd';
    } else if (body.action === 'mark_twijfel') {
      updates.ai_classify_status = 'twijfel';
      updates.status = 'twijfel';
      /* Wie twijfelt, bevestigt niet: anders telt de btw mee terwijl het pakket op deze bon vastloopt. */
      updates.voorbelasting_bevestigd = false;
      if (body.notes) updates.ai_classify_reasoning = body.notes;
    } else if (body.action === 'set_category') {
      const code = body.rgs_code || '';
      if (!RGS_BY_CODE[code]) return NextResponse.json({ error: `Onbekende RGS-code: ${code}` }, { status: 400 });
      updates.rgs_code = code;
      updates.rgs_category_label = RGS_BY_CODE[code].label;
      updates.ai_classify_status = 'manual';
      updates.status = 'bevestigd';
      /* Dan moet hij de bon opnieuw nakijken. */
      if (wisseltPrive) {
        updates.zakelijk_pct = code === PRIVE ? 0 : 100;
        updates.voorbelasting_bevestigd = false;
      }
      if (body.event_id !== undefined) updates.event_id = body.event_id; // null = ontkoppel
    } else if (body.action === 'link_leverancier') {
      // Zelfde zoek-of-maak-patroon als /api/bonnen/commit (new_leverancier_naam):
      // dedup op naam binnen de org, anders nieuwe kaart type 'inkoop'.
      const naam = (body.leverancier_naam || bonRow.winkel || '').trim();
      if (naam.length < 2) return NextResponse.json({ error: 'Geen leveranciersnaam bekend voor deze bon' }, { status: 400 });
      const { data: existing } = await supabase
        .from('leveranciers')
        .select('id')
        .eq('organization_id', orgId)
        .ilike('naam', naam)
        .limit(1)
        .maybeSingle();
      let levId: number | null = existing?.id ?? null;
      if (!levId) {
        const { data: newLev, error: levErr } = await supabase
          .from('leveranciers')
          .insert({ organization_id: orgId, naam, type: 'inkoop' })
          .select('id')
          .single();
        if (levErr || !newLev) return NextResponse.json({ error: levErr?.message || 'Leverancier aanmaken mislukt' }, { status: 500 });
        levId = newLev.id;
      }
      // Alleen de koppeling; classificatie-velden blijven onaangeroerd.
      const { data: gekoppeld, error: linkErr } = await supabase
        .from('bonnen')
        .update({ leverancier_id: levId, winkel: naam })
        .eq('id', body.id)
        .eq('organization_id', orgId)
        .is('locked_at', null)
        .select('id');
      if (linkErr) return NextResponse.json({ error: linkErr.message }, { status: 500 });
      if (!gekoppeld?.length) return NextResponse.json({ error: 'Deze bon is intussen veranderd. Vernieuw de pagina.' }, { status: 409 });
      return NextResponse.json({ ok: true, leverancier_id: levId, created: !existing });
    } else {
      return NextResponse.json({ error: 'Onbekende action' }, { status: 400 });
    }

    /* Is hij sinds het lezen bevestigd of op slot gezet, dan klopt de controle hierboven niet meer. */
    const { data: gedaan, error } = await supabase
      .from('bonnen')
      .update(updates)
      .eq('id', body.id)
      .eq('organization_id', orgId)
      .eq('voorbelasting_bevestigd', bonRow.voorbelasting_bevestigd)
      .is('locked_at', null)
      .select('id');
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    if (!gedaan?.length) return NextResponse.json({ error: 'Deze bon is intussen veranderd. Vernieuw de pagina.' }, { status: 409 });

    return NextResponse.json({ ok: true, ...(bonRow.voorbelasting_bevestigd && updates.voorbelasting_bevestigd === false ? { opnieuw_nakijken: true } : {}) });
  } catch (err: any) {
    console.error('[boekhouder/bonnen PATCH]', err);
    return NextResponse.json({ error: err?.message || 'Onbekende fout' }, { status: 500 });
  }
}
