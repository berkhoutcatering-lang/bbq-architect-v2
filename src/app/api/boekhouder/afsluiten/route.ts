/* /api/boekhouder/afsluiten — maand afsluiten + kwartaal-aangiftecijfers
 *
 * GET ?year=YYYY  → per maand: heeft-data + afgesloten; per kwartaal: de
 *                   BTW-rubrieken (live berekend) + of het al vastgezet is.
 * POST { jaar, maand, action:'sluit'|'heropen' }
 *        sluit   → registreer afsluiting + vergrendel bonnen/facturen van de maand
 *        heropen → alleen als het kwartaal nog niet is vastgezet
 *
 * Geen AI in de loop — cijfers uit financeAnalytics.computeBtwAangifte(),
 * bronnen (facturen + bonnen + kassa) uit lib/btwAangifteBronnen.
 */

import { NextRequest, NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createServerSupabase, createServiceSupabase } from '@/lib/supabase-server';
import { quarterPeriod, computeBtwAangifte, bonWachtOpVoorbelasting } from '@/lib/financeAnalytics';
import { laadAangifteBronnen } from '@/lib/btwAangifteBronnen';
import { kassabonVragen } from '@/lib/factuurBijKassabon';

export const runtime = 'nodejs';

async function resolveOrg(supabase: Awaited<ReturnType<typeof createServerSupabase>>) {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return { error: 'Niet ingelogd', status: 401 as const };
    const { data: m } = await supabase
        .from('organization_members').select('organization_id, role')
        .eq('user_id', user.id).eq('status', 'active').limit(1).maybeSingle();
    if (!m) return { error: 'Geen organisatie', status: 403 as const };
    return { user, orgId: m.organization_id as string, isAdmin: m.role === 'Admin' };
}

const monthRange = (jaar: number, maand: number) => {
    const start = `${jaar}-${String(maand).padStart(2, '0')}-01`;
    const nextY = maand === 12 ? jaar + 1 : jaar;
    const nextM = maand === 12 ? 1 : maand + 1;
    const eind = `${nextY}-${String(nextM).padStart(2, '0')}-01`;
    return { start, eind };
};

/**
 * Een bon op slot is voor een gewone wijziging onzichtbaar: die verandert dan niets en geeft ook geen fout.
 * Alleen unlock_bon haalt hem van slot. Geeft hoeveel er op slot bleven, of null als dat niet te zien is.
 */
async function bonnenVanSlot(sb: SupabaseClient, orgId: string, start: string, eind: string): Promise<number | null> {
    const opSlot = () => sb.from('bonnen').select('id').eq('organization_id', orgId).gte('datum', start).lt('datum', eind).not('locked_at', 'is', null).order('id').limit(1000);
    const { data, error } = await opSlot();
    if (error) return null;
    const ids = (data ?? []).map((b) => b.id as number);
    for (let i = 0; i < ids.length; i += 10) await Promise.all(ids.slice(i, i + 10).map((id) => sb.rpc('unlock_bon', { p_bon_id: id })));
    const na = await opSlot();
    return na.error ? null : (na.data ?? []).length;
}

/**
 * Alleen hierna legt "pakket maken" opnieuw vast, met de cijfers van dan. Een pakket van een maand die dicht bleef houdt de zijne.
 * Een vastgelegd pakket kan niemand via de app wijzigen, dus dit gaat met de serversleutel; dat het de eigenaar is, is hieronder gekeurd.
 */
async function pakkettenOpen(orgId: string, jaar: number, maand: number): Promise<boolean> {
    try {
        const { error } = await createServiceSupabase().from('boekhouder_pakketten').update({ status: 'concept' })
            .eq('organization_id', orgId).eq('period_year', jaar).in('status', ['locked', 'sent'])
            .or(`period_type.eq.jaar,and(period_type.eq.kwartaal,period_quarter.eq.${Math.ceil(maand / 3)}),and(period_type.eq.maand,period_month.eq.${maand})`);
        return !error;
    } catch { return false; }
}

export async function GET(req: NextRequest) {
    const supabase = await createServerSupabase();
    const org = await resolveOrg(supabase);
    if ('error' in org) return NextResponse.json({ error: org.error }, { status: org.status });

    const year = Number(req.nextUrl.searchParams.get('year')) || new Date().getFullYear();

    const [bronnen, afsluitResp, vastResp] = await Promise.all([
        laadAangifteBronnen(supabase, org.orgId, `${year}-01-01`, `${year}-12-31`),
        supabase.from('maand_afsluitingen').select('maand').eq('organization_id', org.orgId).eq('jaar', year),
        supabase.from('btw_aangiftes').select('kwartaal, saldo').eq('organization_id', org.orgId).eq('jaar', year),
    ]);
    if (bronnen.fout) return NextResponse.json({ error: bronnen.fout }, { status: 500 });

    const { facturen, bonnen, kassa } = bronnen;
    const afgesloten = new Set((afsluitResp.data || []).map(r => r.maand));
    const vastgezet = new Map((vastResp.data || []).map(r => [r.kwartaal, Number(r.saldo)]));

    const heeftData = (mnd: number) => {
        const mm = String(mnd).padStart(2, '0');
        return facturen.some(f => (f.datum || '').slice(5, 7) === mm)
            || bonnen.some(b => String(b.datum || '').slice(5, 7) === mm)
            || kassa.some(k => k.datum.slice(5, 7) === mm);
    };
    const maanden = Array.from({ length: 12 }, (_, i) => ({
        maand: i + 1,
        heeft_data: heeftData(i + 1),
        afgesloten: afgesloten.has(i + 1),
        /* Een pakket zet bonnen op slot zonder de maand af te sluiten. Zonder dit is er dan geen weg terug. */
        op_slot: bonnen.some(r => !!r.locked_at && Number((r.datum || '').slice(5, 7)) === i + 1),
    }));

    const kwartalen = [1, 2, 3, 4].map(q => {
        const period = quarterPeriod(year, q as 1 | 2 | 3 | 4);
        const r = computeBtwAangifte(facturen, bonnen, period, kassa);
        const wachtend = bonnen.filter(b =>
            !!b.datum && b.datum >= period.start_date && b.datum <= period.end_date && bonWachtOpVoorbelasting(b));
        const maandenInQ = [(q - 1) * 3 + 1, (q - 1) * 3 + 2, (q - 1) * 3 + 3];
        return {
            kwartaal: q,
            rubrieken: r,
            /* Elke kassadag van het kwartaal — ook uitgesloten dagen — zodat
               testbestellingen zichtbaar zijn en Mathijs zelf kiest. */
            kassa_dagen: bronnen.kassa_dagen.filter(d => d.datum >= period.start_date && d.datum <= period.end_date),
            /* Ook bonnen zonder btw en creditbonnen: die verdwenen anders uit beeld. */
            na_te_kijken: bonnen.filter(b => !!b.datum && b.datum >= period.start_date && b.datum <= period.end_date && b.voorbelasting_bevestigd !== true).length,
            /* Wachtende bonnen die op slot zitten kunnen pas na heropenen van de maand bevestigd worden. */
            wachtend_vergrendeld: wachtend.filter(b => !!b.locked_at).length,
            /* Facturen met een kassabon die nagekeken moeten worden. */
            kassabon_vragen: kassabonVragen(facturen.filter(f => !!f.datum && f.datum >= period.start_date && f.datum <= period.end_date)),
            vastgezet: vastgezet.has(q),
            alle_maanden_afgesloten: maandenInQ.every(m => afgesloten.has(m) || !heeftData(m)),
        };
    });

    return NextResponse.json({
        year, maanden, kwartalen,
        kassa_fout: bronnen.kassa_fout,
        kassa_uitsluiten_beschikbaar: bronnen.kassa_uitsluiten_beschikbaar,
        verlegd_beschikbaar: bronnen.verlegd_beschikbaar,
    });
}

export async function POST(req: NextRequest) {
    const supabase = await createServerSupabase();
    const org = await resolveOrg(supabase);
    if ('error' in org) return NextResponse.json({ error: org.error }, { status: org.status });
    if (!org.isAdmin) return NextResponse.json({ error: 'Alleen de eigenaar sluit een maand af of haalt hem van slot.' }, { status: 403 });

    const body = await req.json().catch(() => null) as { jaar?: number; maand?: number; action?: string } | null;
    const jaar = body?.jaar, maand = body?.maand, action = body?.action;
    if (typeof jaar !== 'number' || typeof maand !== 'number' || maand < 1 || maand > 12) {
        return NextResponse.json({ error: 'jaar + maand (1-12) verplicht' }, { status: 400 });
    }
    const { start, eind } = monthRange(jaar, maand);

    if (action === 'sluit') {
        const { error: insErr } = await supabase.from('maand_afsluitingen')
            .insert({ organization_id: org.orgId, jaar, maand, afgesloten_by: org.user.id });
        if (insErr && !insErr.message.includes('duplicate')) {
            return NextResponse.json({ error: insErr.message }, { status: 500 });
        }
        /* Vergrendel de bonnen + facturen van de maand (alleen nog-open records). */
        const [b, f] = await Promise.all(['bonnen', 'facturen'].map((tabel) => supabase.from(tabel).update({ locked_at: new Date().toISOString() })
            .eq('organization_id', org.orgId).gte('datum', start).lt('datum', eind).is('locked_at', null)));
        if (b.error || f.error) return NextResponse.json({ error: 'De maand is afgesloten, maar niet alles staat op slot. Probeer het nog eens.' }, { status: 500 });
        return NextResponse.json({ ok: true });
    }

    if (action === 'heropen') {
        /* Niet heropenen als het kwartaal al is vastgezet. */
        const kwartaal = Math.ceil(maand / 3);
        const { data: vast, error: vastFout } = await supabase.from('btw_aangiftes').select('id')
            .eq('organization_id', org.orgId).eq('jaar', jaar).eq('kwartaal', kwartaal).maybeSingle();
        if (vastFout) return NextResponse.json({ error: 'Het is niet te zien of dit kwartaal al vastgezet is. Er is niets veranderd; probeer het zo nog eens.' }, { status: 500 });
        if (vast) {
            return NextResponse.json({ error: `Kwartaal Q${kwartaal} is al vastgezet — ontgrendel eerst de aangifte.` }, { status: 409 });
        }
        /* De bonnen als laatste: zolang die op slot zitten staat de knop er nog, en kan het na een fout opnieuw. */
        if (!await pakkettenOpen(org.orgId, jaar, maand)) return NextResponse.json({ error: 'Het pakket voor de boekhouder kon niet open. Er is niets van slot; probeer het nog eens.' }, { status: 500 });
        const { error: fFout } = await supabase.from('facturen').update({ locked_at: null })
            .eq('organization_id', org.orgId).gte('datum', start).lt('datum', eind);
        if (fFout) return NextResponse.json({ error: 'De facturen kwamen niet van slot, en de bonnen dus ook nog niet. Probeer het nog eens.' }, { status: 500 });
        const over = await bonnenVanSlot(supabase, org.orgId, start, eind);
        if (over !== 0) return NextResponse.json({ error: over === null ? 'Het is niet te zien of alle bonnen van slot zijn. Probeer het nog eens.' : `${over} ${over === 1 ? 'bon bleef' : 'bonnen bleven'} op slot. Probeer het nog eens.` }, { status: 500 });
        /* Een pakket zet bonnen op slot zonder de maand af te sluiten; dan is er hier niets te halen. */
        const { error: mFout } = await supabase.from('maand_afsluitingen').delete()
            .eq('organization_id', org.orgId).eq('jaar', jaar).eq('maand', maand);
        if (mFout) return NextResponse.json({ error: 'De bonnen en facturen zijn van slot. Of de maand zelf ook weer open is, is niet te zien. Staat hij nog op afgesloten? Probeer het dan nog eens.' }, { status: 500 });
        return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: 'Onbekende actie' }, { status: 400 });
}
