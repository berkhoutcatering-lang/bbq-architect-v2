// src/lib/bbq-context.ts
// Laadt live Supabase-data per pagina en formatteert ze voor de AI systeem-prompt.

import type { SupabaseClient } from '@supabase/supabase-js';
import { laadJaarVerkoop } from '@/lib/btwAangifteBronnen';
import { groei, jaaromzet, jaaromzetTekst, OMZET_ONBEKEND } from '@/lib/jaaromzet';
import { isKantoorNotitie } from '@/lib/kantoor/week/week';
import { amsterdamDag } from '@/lib/today/vandaagBlokken';

function euro(n: number | null | undefined): string {
    return '\u20ac' + Number(n || 0).toFixed(2);
}

interface OfferteContext {
    items?: Array<{ qty?: number; unit_price?: number; btw_rate?: number }>;
    korting?: number | string;
    vaste_kosten?: Array<{ bedrag?: number | string }>;
    aantal_gasten?: number;
    basis_prijs_pp?: number;
}

function calcOfferteTotaal(o: OfferteContext): number {
    if (o.items && Array.isArray(o.items) && o.items.length > 0) {
        const sub = o.items.reduce(function (s, item) {
            const line = (item.qty || 0) * (item.unit_price || 0);
            const btw = line * ((item.btw_rate || 0) / 100);
            return s + line + btw;
        }, 0);
        const korting = Number(o.korting || 0);
        const vaste = (o.vaste_kosten || []).reduce(function (s, k) { return s + Number(k.bedrag || 0); }, 0);
        return sub - korting + vaste;
    }
    const gasten = o.aantal_gasten || 0;
    const ppp = o.basis_prijs_pp || 0;
    const korting = Number(o.korting || 0);
    const vaste = (o.vaste_kosten || []).reduce(function (s, k) { return s + Number(k.bedrag || 0); }, 0);
    return gasten * ppp - korting + vaste;
}

// ── Page context loaders ──────────────────────────────────────────────────────

async function loadEventsContext(sb: SupabaseClient, orgId: string): Promise<Record<string, unknown>> {
    const today = new Date().toISOString().slice(0, 10);
    const { data: events } = await sb.from('events').select('*').eq('organization_id', orgId).gte('date', today).order('date').limit(10);
    /* recepten samengevouwen onder gerechten 2026-05-01. */
    const { data: gerechten } = await sb.from('gerechten').select('id,naam,gang_slug,porties,target_prep_time').eq('organization_id', orgId).limit(50);
    return { events: events || [], gerechten: gerechten || [] };
}

async function loadAgendaContext(sb: SupabaseClient, orgId: string): Promise<Record<string, unknown>> {
    const { data: events } = await sb.from('events').select('id,name,date,guests,status,location').eq('organization_id', orgId).order('date').limit(20);
    const { data: tasks } = await sb.from('prep_tasks').select('*').eq('organization_id', orgId).order('created_at', { ascending: false }).limit(20);
    /* "Allergieën gevraagd" en "bestelronde klaar" zijn aantekeningen van het kantoor, geen keukenwerk. */
    return { events: events || [], prep_tasks: (tasks || []).filter((t: { batch_key?: string | null }) => !isKantoorNotitie(t.batch_key)) };
}

async function loadOffortesContext(sb: SupabaseClient, orgId: string): Promise<Record<string, unknown>> {
    const { data } = await sb.from('offertes').select('id,nummer,status,client_naam,datum,geldig_tot,aantal_gasten,basis_prijs_pp,items,korting,vaste_kosten,menu_selectie').eq('organization_id', orgId).order('datum', { ascending: false }).limit(30);
    const offertes = (data || []) as OfferteContext[];
    const totaal = offertes.reduce(function (s, o) { return s + calcOfferteTotaal(o); }, 0);
    const open = offertes.filter(function (o) { return (o as Record<string, unknown>).status === 'concept' || (o as Record<string, unknown>).status === 'verzonden'; });
    const openTotaal = open.reduce(function (s, o) { return s + calcOfferteTotaal(o); }, 0);
    return { offertes, totaal_omzet: totaal, open_offertes: open.length, open_totaal: openTotaal };
}

async function loadFacturenContext(sb: SupabaseClient, orgId: string): Promise<Record<string, unknown>> {
    /* `facturen` kent geen korting/vaste_kosten-kolommen (anders dan offertes);
       die zitten in `items`. Ze tóch opvragen liet PostgREST de hele query
       weigeren, waardoor de AI nul facturen zag. */
    const { data } = await sb.from('facturen').select('id,nummer,client_naam,datum,vervaldatum,status,items').eq('organization_id', orgId).order('datum', { ascending: false }).limit(30);
    const facturen = (data || []) as Record<string, unknown>[];
    const calcTotaal = function (f: Record<string, unknown>): number {
        const items = f.items as Array<{ qty?: number; unit_price?: number; btw_rate?: number }> | undefined;
        if (items && items.length > 0) {
            const sub = items.reduce(function (s, i) { return s + (i.qty || 0) * (i.unit_price || 0) * (1 + (i.btw_rate || 0) / 100); }, 0);
            return sub - Number(f.korting || 0) + ((f.vaste_kosten as Array<{ bedrag?: number | string }>) || []).reduce(function (s, k) { return s + Number(k.bedrag || 0); }, 0);
        }
        return 0;
    };
    const open = facturen.filter(function (f) { return f.status === 'verzonden' || f.status === 'concept'; });
    const betaald = facturen.filter(function (f) { return f.status === 'betaald'; });
    const today = new Date().toISOString().slice(0, 10);
    const vervallen = open.filter(function (f) { return f.vervaldatum && (f.vervaldatum as string) < today; });
    return {
        facturen,
        open_facturen: open.length,
        open_totaal: open.reduce(function (s, f) { return s + calcTotaal(f); }, 0),
        betaald_totaal: betaald.reduce(function (s, f) { return s + calcTotaal(f); }, 0),
        vervallen_facturen: vervallen.length
    };
}

async function loadGerechtenContext(sb: SupabaseClient, orgId: string): Promise<Record<string, unknown>> {
    const { data: gangen } = await sb.from('gangen').select('*').eq('organization_id', orgId).order('volgorde');
    const { data: gerechten } = await sb.from('gerechten').select('id,naam,gang_slug,beschrijving,tags,allergenen,kostprijs_pp,actief').eq('organization_id', orgId).order('volgorde');
    return { gangen: gangen || [], gerechten: gerechten || [], totaal: (gerechten || []).length };
}

async function loadReceptenContext(sb: SupabaseClient, orgId: string): Promise<Record<string, unknown>> {
    /* /recepten leeft nu onder /gerechten — receptuur (bereidingswijze, porties,
       wijn-suggestie) zit op de gerecht-rij. Alias-key 'recepten' behouden zodat
       AI-prompts die om recepten vragen niet breken. */
    const { data: gerechten } = await sb.from('gerechten').select('id,naam,gang_slug,porties,target_prep_time,bereidingswijze,ingredienten,allergenen,kostprijs_pp,wijn_suggestie,service_tip').eq('organization_id', orgId).order('naam');
    /* Voorraad heet in de database current_stock/min_stock — niet hoeveelheid/min_par. */
    const { data: inventory } = await sb.from('inventory').select('id,naam,current_stock,unit,min_stock,purchase_price').eq('organization_id', orgId).order('naam');
    return { recepten: gerechten || [], inventory: inventory || [] };
}


/**
 * Wat Rook moet weten om over de productie mee te denken.
 *
 * Aanleiding, letterlijk: "hey ai rook, het is vandaag dinsdag en morgen staat
 * er niks, zal ik anders batches vooruit maken? zo ja wat staat er op de
 * planning en is te kort op voorraad?"
 *
 * Om daar antwoord op te geven heeft hij vier dingen nodig, en niet meer:
 * wanneer het druk wordt, wat er vooruit gemaakt mág worden, wat zó lang duurt
 * dat het nu al moet beginnen, en wat er op is. De rest is ruis in een prompt
 * die elke vraag meegaat.
 */
async function loadKeukenContext(sb: SupabaseClient, orgId: string): Promise<Record<string, unknown>> {
    const vandaag = new Date();
    const overDrieWeken = new Date(vandaag.getTime() + 21 * 86400000);
    const isoDag = (d: Date) => d.toISOString().slice(0, 10);

    const [{ data: events }, { data: inventory }, { data: taken }, { data: bouwstenen }] = await Promise.all([
        sb.from('events').select('id, name, date, guests, status, menu')
            .eq('organization_id', orgId)
            .gte('date', isoDag(vandaag)).lte('date', isoDag(overDrieWeken))
            .order('date'),
        sb.from('inventory').select('naam, current_stock, min_stock, unit, categorie')
            .eq('organization_id', orgId),
        sb.from('prep_tasks').select('id, text, status, scheduled_at, duur_actief_min, duur_passief_min')
            .eq('organization_id', orgId).not('status', 'in', '(done,skipped)')
            .order('scheduled_at', { nullsFirst: false }).limit(40),
        /* Bouwstenen mét eigen stappen: dát zijn de dingen die vooruit mogen. */
        sb.from('components').select('id, name, base_unit, base_cost_cents, uit_gerecht_id')
            .eq('organization_id', orgId).not('uit_gerecht_id', 'is', null),
    ]);

    const laag = (inventory || []).filter(function (i: Record<string, unknown>) {
        return (i.min_stock as number) > 0 && (i.current_stock as number) <= (i.min_stock as number);
    });

    /* Hoeveel werk zit er in elk onderdeel, en in hoeveel gerechten komt het
       terug? Een kruidenmengsel dat in zes gerechten zit is de moeite van
       vooruit maken waard; eentje dat in één gerecht zit meestal niet. */
    const componentIds = (bouwstenen || []).map(function (c: Record<string, unknown>) { return c.id as number; });
    let vooruit: Record<string, unknown>[] = [];

    if (componentIds.length > 0) {
        const [{ data: stappen }, { data: gebruik }] = await Promise.all([
            sb.from('recipe_steps').select('component_id, duur_actief_min, duur_passief_min')
                .eq('organization_id', orgId).in('component_id', componentIds),
            sb.from('gerecht_components').select('component_id, gerecht_id')
                .eq('organization_id', orgId).in('component_id', componentIds),
        ]);

        vooruit = (bouwstenen || []).map(function (c: Record<string, unknown>) {
            const eigen = (stappen || []).filter(function (s: Record<string, unknown>) { return s.component_id === c.id; });
            const werk = eigen.reduce(function (a: number, s: Record<string, unknown>) { return a + ((s.duur_actief_min as number) || 0); }, 0);
            const wacht = eigen.reduce(function (a: number, s: Record<string, unknown>) { return a + ((s.duur_passief_min as number) || 0); }, 0);
            const inGerechten = (gebruik || []).filter(function (g: Record<string, unknown>) { return g.component_id === c.id; }).length;
            return {
                naam: c.name,
                stappen: eigen.length,
                werk_min: werk,
                wacht_min: wacht,
                gebruikt_in_gerechten: inGerechten || 1,
                kostprijs_bekend: ((c.base_cost_cents as number) || 0) > 0,
                eenheid: c.base_unit,
            };
        }).filter(function (v: Record<string, unknown>) { return (v.stappen as number) > 0; })
          .sort(function (a: Record<string, unknown>, b: Record<string, unknown>) {
              return (b.gebruikt_in_gerechten as number) - (a.gebruikt_in_gerechten as number);
          });
    }

    /* Gerechten waar dagen wachttijd in zit. Die bepalen wanneer je moet
       beginnen, en dat is precies wat je vergeet als je op de dag zelf kijkt. */
    const { data: langeStappen } = await sb
        .from('recipe_steps')
        .select('gerecht_id, duur_passief_min, tekst')
        .eq('organization_id', orgId).gte('duur_passief_min', 720);

    const perGerecht = new Map<string, number>();
    (langeStappen || []).forEach(function (s: Record<string, unknown>) {
        if (!s.gerecht_id) return;
        const id = s.gerecht_id as string;
        perGerecht.set(id, (perGerecht.get(id) || 0) + ((s.duur_passief_min as number) || 0));
    });

    let langeDoorlooptijd: Record<string, unknown>[] = [];
    if (perGerecht.size > 0) {
        const { data: namen } = await sb.from('gerechten').select('id, naam')
            .eq('organization_id', orgId).in('id', [...perGerecht.keys()]);
        langeDoorlooptijd = (namen || []).map(function (g: Record<string, unknown>) {
            return {
                naam: g.naam,
                dagen_vooraf: Math.ceil((perGerecht.get(g.id as string) || 0) / 1440),
            };
        }).sort(function (a: Record<string, unknown>, b: Record<string, unknown>) {
            return (b.dagen_vooraf as number) - (a.dagen_vooraf as number);
        });
    }

    return {
        keuken_vandaag: isoDag(vandaag),
        keuken_events: events || [],
        keuken_lage_voorraad: laag,
        keuken_open_taken: taken || [],
        keuken_mag_vooruit: vooruit,
        keuken_lange_doorlooptijd: langeDoorlooptijd,
    };
}

async function loadVoorraadContext(sb: SupabaseClient, orgId: string): Promise<Record<string, unknown>> {
    const { data: inventory } = await sb.from('inventory').select('*').eq('organization_id', orgId).order('naam');
    const laag = (inventory || []).filter(function (i: Record<string, unknown>) { return (i.current_stock as number) <= (i.min_stock as number); });
    return { inventory: inventory || [], lage_voorraad: laag, laag_count: laag.length };
}

async function loadInkoopContext(sb: SupabaseClient, orgId: string): Promise<Record<string, unknown>> {
    const { data: inventory } = await sb.from('inventory').select('id,naam,current_stock,min_stock,unit,purchase_price,supplier').eq('organization_id', orgId).order('naam');
    const { data: gerechten } = await sb.from('gerechten').select('naam,ingredienten,ingredienten_winkels,ingredient_costs').eq('organization_id', orgId).limit(50);
    return { inventory: inventory || [], gerechten: gerechten || [] };
}

async function loadHaccpContext(sb: SupabaseClient, orgId: string): Promise<Record<string, unknown>> {
    const { data: logs } = await sb.from('haccp_logs').select('*').eq('organization_id', orgId).order('created_at', { ascending: false }).limit(50);
    const { data: events } = await sb.from('events').select('id,name,date').eq('organization_id', orgId).gte('date', new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10)).order('date');
    return { haccp_logs: logs || [], recent_events: events || [] };
}

async function loadServiceContext(sb: SupabaseClient, orgId: string): Promise<Record<string, unknown>> {
    const today2 = new Date().toISOString().slice(0, 10);
    const { data: events } = await sb.from('events').select('*').eq('organization_id', orgId).eq('date', today2).order('created_at');
    const { data: gerechten } = await sb.from('gerechten').select('naam,gang_slug,battle_plan_steps,target_prep_time,service_image').eq('organization_id', orgId).order('volgorde');
    return { vandaag_events: events || [], gerechten: gerechten || [] };
}

async function loadUrenContext(sb: SupabaseClient, orgId: string): Promise<Record<string, unknown>> {
    const maandAgo = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
    const { data: logs } = await sb.from('time_logs').select('*').eq('organization_id', orgId).gte('date', maandAgo).order('date', { ascending: false });
    return { uren_logs: logs || [] };
}

async function loadMaterieelContext(sb: SupabaseClient, orgId: string): Promise<Record<string, unknown>> {
    const { data: items } = await sb.from('materieel').select('*').eq('organization_id', orgId).order('naam');
    return { materieel: items || [] };
}

async function loadLogistiekContext(sb: SupabaseClient, orgId: string): Promise<Record<string, unknown>> {
    const today3 = new Date().toISOString().slice(0, 10);
    const { data: events } = await sb.from('events').select('*').eq('organization_id', orgId).gte('date', today3).order('date').limit(5);
    /* materieel heeft `type` en `status` — geen categorie/actief. */
    const { data: materieel } = await sb.from('materieel').select('id,naam,type,status').eq('organization_id', orgId).order('naam');
    return { komende_events: events || [], materieel: materieel || [] };
}

async function loadBoekhoudingContext(sb: SupabaseClient, orgId: string): Promise<Record<string, unknown>> {
    const nu = new Date();
    const jaarHuidig = nu.getFullYear();
    const jaarVorig = jaarHuidig - 1;
    const kwartaal = Math.floor(nu.getMonth() / 3) + 1;
    const startHuidig = `${jaarHuidig}-01-01`;

    /* De omzet komt uit de gedeelde lader (kassa, webshop en facturen), voor dit en vorig jaar.
       Plus bonnen met rgs_code WAfsInv voor investeringen-bucket (KIA-context). */
    const [
        offertesRes, facturenRes, bonnenInvRes, bonnenAllRes, verkoop, verkoopVorig,
    ] = await Promise.all([
        sb.from('offertes')
            .select('datum,status,items,korting,vaste_kosten,basis_prijs_pp,aantal_gasten').eq('organization_id', orgId)
            .gte('datum', startHuidig)
            .order('datum', { ascending: false }).limit(100),
        sb.from('facturen')
            .select('datum,status,items').eq('organization_id', orgId)
            .gte('datum', startHuidig)
            .order('datum', { ascending: false }).limit(100),
        sb.from('bonnen')
            .select('id,datum,totaal_bedrag,rgs_code,winkel,notities').eq('organization_id', orgId)
            .eq('rgs_code', 'WAfsInv')
            .gte('datum', startHuidig)
            .order('datum', { ascending: false }).limit(30),
        sb.from('bonnen')
            .select('datum,totaal_bedrag,btw_laag_bedrag,btw_hoog_bedrag,rgs_code').eq('organization_id', orgId)
            .gte('datum', startHuidig)
            .limit(500),
        laadJaarVerkoop(sb, orgId, jaarHuidig),
        laadJaarVerkoop(sb, orgId, jaarVorig),
    ]);

    const facturen = facturenRes.data || [];

    /* eslint-disable @typescript-eslint/no-explicit-any */
    /* Kassa niet te lezen = geen omzet noemen. Een te laag bedrag is erger dan geen bedrag. */
    const omzetFout = verkoop.fout || verkoopVorig.fout;
    const dit = omzetFout ? null : jaaromzet(verkoop.facturen, verkoop.verkoop, jaarHuidig);
    const vorig = omzetFout ? null : jaaromzet(verkoopVorig.facturen, verkoopVorig.verkoop, jaarVorig);
    const dagInJaar = amsterdamDag(nu).slice(4);
    const yoyDelta = omzetFout ? null : groei(
        jaaromzet(verkoop.facturen, verkoop.verkoop, jaarHuidig, `${jaarHuidig}${dagInJaar}`).totaal,
        jaaromzet(verkoopVorig.facturen, verkoopVorig.verkoop, jaarVorig, `${jaarVorig}${dagInJaar}`).totaal,
    );
    if (omzetFout) console.error('[bbq-context] omzet:', omzetFout);

    /* Margelek-alerts: maanden in huidige jaar waar marge_pct < 30% obv
       betaalde facturen, gegroepeerd per maand. Heuristisch — accurate marge
       vereist food-cost-koppeling die hier te zwaar zou worden. */
    const margePerMaand: Record<string, { omzet: number; korting: number; vk: number }> = {};
    for (const f of facturen) {
        const f2 = f as any;
        if (f2.status !== 'betaald' || !f2.datum) continue;
        const m = f2.datum.slice(0, 7);
        if (!margePerMaand[m]) margePerMaand[m] = { omzet: 0, korting: 0, vk: 0 };
        const omz = (f2.items || []).reduce((s: number, it: any) =>
            s + ((it.qty || 0) * (it.prijs || 0)), 0);
        margePerMaand[m].omzet += omz;
        margePerMaand[m].korting += Number(f2.korting) || 0;
        margePerMaand[m].vk += (Array.isArray(f2.vaste_kosten)
            ? f2.vaste_kosten.reduce((s: number, k: any) => s + (Number(k.bedrag) || 0), 0)
            : 0);
    }
    const margelek_alerts = Object.entries(margePerMaand)
        .filter(([, v]) => v.omzet > 0 && (v.korting / v.omzet) > 0.20)
        .map(([maand, v]) => ({ maand, omzet: Math.round(v.omzet), korting_pct: Math.round((v.korting / v.omzet) * 100) }));

    /* Investeringen-bucket: bonnen met WAfsInv (KIA-relevant). Aggregaat +
       de top-10 voor context. Houd zo klein mogelijk. */
    const bonnenInv = (bonnenInvRes.data || []) as any[];
    const investeringen_jaar = {
        totaal: bonnenInv.reduce((s, b) => s + (Number(b.totaal_bedrag) || 0), 0),
        aantal: bonnenInv.length,
        top: bonnenInv.slice(0, 10).map(b => ({
            id: b.id,
            datum: b.datum,
            bedrag: Number(b.totaal_bedrag) || 0,
            omschrijving: (b.notities || b.winkel || '').slice(0, 40),
        })),
    };

    /* Voorbelasting-totaal (alle bonnen, niet alleen WAfsInv). Voor BTW-tab. */
    const bonnenAll = (bonnenAllRes.data || []) as any[];
    const voorbelasting = bonnenAll.reduce((s, b) =>
        s + (Number(b.btw_laag_bedrag) || 0) + (Number(b.btw_hoog_bedrag) || 0), 0);

    return {
        offertes: offertesRes.data || [],
        facturen,
        kwartaal,
        jaar: jaarHuidig,
        yoyDelta,
        margelek_alerts,
        investeringen_jaar,
        voorbelasting_jaar: Math.round(voorbelasting),
        omzet_jaar: dit ? Math.round(dit.totaal) : null,
        omzet_vorig_jaar: vorig && vorig.totaal > 0 ? Math.round(vorig.totaal) : null,
        omzet_tekst: dit && vorig ? jaaromzetTekst(dit, vorig) : [OMZET_ONBEKEND],
    };
}

async function loadDashboardContext(sb: SupabaseClient, orgId: string): Promise<Record<string, unknown>> {
    const today4 = new Date().toISOString().slice(0, 10);
    const week = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
    const [evRes, invRes, offRes] = await Promise.all([
        sb.from('events').select('id,name,date,guests,status').eq('organization_id', orgId).gte('date', today4).lte('date', week).order('date'),
        sb.from('inventory').select('naam,current_stock,min_stock,unit').eq('organization_id', orgId).lte('current_stock', 9999).order('naam'),
        sb.from('offertes').select('status,items,korting,vaste_kosten,basis_prijs_pp,aantal_gasten').eq('organization_id', orgId).order('datum', { ascending: false }).limit(20),
    ]);
    const invLaag = ((invRes.data || []) as Record<string, unknown>[]).filter(function (i) { return (i.current_stock as number) <= (i.min_stock as number); });
    return {
        events_deze_week: evRes.data || [],
        lage_voorraad: invLaag,
        recente_offertes: offRes.data || []
    };
}

async function loadMenuEngineeringContext(sb: SupabaseClient, orgId: string): Promise<Record<string, unknown>> {
    const { data: gerechten } = await sb.from('gerechten').select('naam,gang_slug,kostprijs_pp,tags').eq('organization_id', orgId).order('volgorde');
    const { data: offertes } = await sb.from('offertes').select('menu_selectie,basis_prijs_pp').eq('organization_id', orgId).limit(50);
    return { gerechten: gerechten || [], offertes: offertes || [] };
}

// ── Main export ───────────────────────────────────────────────────────────────

/**
 * Laadt de data die de AI voor een pagina nodig heeft.
 *
 * De aanroeper geeft de client én de organisatie mee. Dat is met opzet:
 * eerder maakte deze module zélf een anonieme verbinding, en die ziet door de
 * beveiliging (RLS) nul rijen — de financiën-AI antwoordde dus altijd met
 * "geen data", en meldde zelfs zelf dat €0 voorbelasting onwaarschijnlijk was.
 *
 * `orgId` is verplicht, geen optie: de cron-route werkt met een service-sleutel
 * die álle organisaties kan zien. Zonder expliciet filter zou de samenvatting
 * van de ene cateraar de cijfers van de andere bevatten. Elke query hier filtert
 * daarom op organization_id.
 */
export async function loadPageContext(
    pathname: string,
    sb: SupabaseClient,
    orgId: string,
): Promise<Record<string, unknown>> {
    try {
        if (pathname === '/' || pathname === '') return await loadDashboardContext(sb, orgId);
        if (pathname.startsWith('/events')) return await loadEventsContext(sb, orgId);
        if (pathname.startsWith('/agenda')) return await loadAgendaContext(sb, orgId);
        if (pathname.startsWith('/offertes')) return await loadOffortesContext(sb, orgId);
        if (pathname.startsWith('/facturen')) return await loadFacturenContext(sb, orgId);
        if (pathname.startsWith('/gerechten')) {
            /* De keuken-hub: hier staan de gerechten én wordt over de productie
               gepraat. Allebei meesturen, want "zal ik batches vooruit maken?"
               is geen vraag over een gerecht maar over de week. */
            const [gerechten, keuken] = await Promise.all([
                loadGerechtenContext(sb, orgId),
                loadKeukenContext(sb, orgId),
            ]);
            return { ...gerechten, ...keuken };
        }
        if (pathname.startsWith('/recepten')) return await loadReceptenContext(sb, orgId);
        if (pathname.startsWith('/keuken')) return await loadKeukenContext(sb, orgId);
        if (pathname.startsWith('/voorraad')) return await loadVoorraadContext(sb, orgId);
        if (pathname.startsWith('/inkoop')) return await loadInkoopContext(sb, orgId);
        if (pathname.startsWith('/haccp')) return await loadHaccpContext(sb, orgId);
        if (pathname.startsWith('/events/') && pathname.endsWith('/service')) return await loadServiceContext(sb, orgId);
        if (pathname.startsWith('/uren')) return await loadUrenContext(sb, orgId);
        if (pathname.startsWith('/materieel')) return await loadMaterieelContext(sb, orgId);
        if (pathname.startsWith('/logistiek')) return await loadLogistiekContext(sb, orgId);
        if (pathname.startsWith('/boekhouding') || pathname.startsWith('/financien')) return await loadBoekhoudingContext(sb, orgId);
        if (pathname.startsWith('/marges')) return await loadMenuEngineeringContext(sb, orgId);
        return {};
    } catch (err) {
        console.error('[bbq-context] loadPageContext error:', err);
        return {};
    }
}

// ── Context → prompt text ─────────────────────────────────────────────────────

/* eslint-disable @typescript-eslint/no-explicit-any */
export function formatContext(pathname: string, data: Record<string, any>): string {
    if (!data || Object.keys(data).length === 0) return '';

    const lines: string[] = ['\n\n--- LIVE DATA UIT HET SYSTEEM ---'];

    // Dashboard
    if (data.events_deze_week !== undefined) {
        lines.push('Events deze week: ' + (data.events_deze_week.length));
        (data.events_deze_week || []).forEach(function (e: any) {
            lines.push('  - ' + e.name + ' | ' + e.date + ' | ' + e.guests + ' gasten | status: ' + e.status);
        });
        lines.push('Lage voorraad: ' + (data.lage_voorraad || []).length + ' items');
        (data.lage_voorraad || []).forEach(function (i: any) {
            lines.push('  - ' + i.naam + ': ' + i.current_stock + '/' + i.min_stock + ' ' + i.unit + ' (TE LAAG)');
        });
    }

    // Keuken — genoeg om over de productie mee te denken, niet meer
    if (data.keuken_vandaag) {
        lines.push('Vandaag: ' + data.keuken_vandaag);

        const ev = data.keuken_events || [];
        lines.push('Events in de komende drie weken: ' + ev.length);
        ev.forEach(function (e: any) {
            const dagen = Math.round((Date.parse(e.date) - Date.parse(data.keuken_vandaag)) / 86400000);
            lines.push('  - ' + e.date + ' (over ' + dagen + ' dagen) | ' + e.name + ' | ' + (e.guests || 0) + ' gasten | ' + e.status);
        });
        if (ev.length === 0) lines.push('  (geen events gepland — een lege dag is een dag om vooruit te werken)');

        const vooruit = data.keuken_mag_vooruit || [];
        if (vooruit.length > 0) {
            lines.push('Onderdelen die vooruit gemaakt mogen worden (eigen stappen, los van het gerecht):');
            vooruit.forEach(function (v: any) {
                lines.push('  - ' + v.naam + ': ' + v.stappen + ' stappen, ' + v.werk_min + ' min werk'
                    + (v.wacht_min > 0 ? ' + ' + v.wacht_min + ' min wachten' : '')
                    + ' | in ' + v.gebruikt_in_gerechten + ' gerecht(en)'
                    + (v.kostprijs_bekend ? '' : ' | LET OP: kostprijs nog niet ingevuld'));
            });
        }

        const lang = data.keuken_lange_doorlooptijd || [];
        if (lang.length > 0) {
            lines.push('Gerechten die dagen vooraf moeten beginnen:');
            lang.forEach(function (g: any) {
                lines.push('  - ' + g.naam + ': begin ' + g.dagen_vooraf + ' dagen voor de uitlevering');
            });
        }

        const laag = data.keuken_lage_voorraad || [];
        lines.push('Onder het minimum: ' + laag.length + ' artikelen');
        laag.slice(0, 15).forEach(function (i: any) {
            lines.push('  - ' + i.naam + ': ' + i.current_stock + '/' + i.min_stock + ' ' + i.unit);
        });

        const taken = data.keuken_open_taken || [];
        lines.push('Open prep-taken: ' + taken.length);
        taken.slice(0, 10).forEach(function (t: any) {
            lines.push('  - ' + t.text + (t.scheduled_at ? ' | gepland ' + String(t.scheduled_at).slice(0, 10) : ' | niet ingepland'));
        });
    }

    // Events
    if (data.events && pathname && pathname.startsWith('/events')) {
        lines.push('Aankomende events (' + data.events.length + '):');
        (data.events || []).forEach(function (e: any) {
            lines.push('  - [' + e.id + '] ' + e.name + ' | ' + e.date + ' | ' + (e.guests || 0) + ' gasten | \u20ac' + (e.ppp || 0).toFixed(2) + '/p.p. | status: ' + e.status + (e.location ? ' | ' + e.location : ''));
            if (e.menu && e.menu.length > 0) {
                lines.push('    Menu: ' + e.menu.join(', '));
            }
        });
        if (data.recepten && data.recepten.length > 0) {
            lines.push('Beschikbare recepten (' + data.recepten.length + '): ' + data.recepten.map(function (r: any) { return r.naam; }).join(', '));
        }
    }

    // Offertes
    if (data.offertes && pathname && pathname.startsWith('/offertes')) {
        lines.push('Offertes (' + data.offertes.length + '):');
        lines.push('  Totale pipeline omzet: ' + euro(data.totaal_omzet));
        lines.push('  Open offertes: ' + data.open_offertes + ' | Open bedrag: ' + euro(data.open_totaal));
        (data.offertes || []).slice(0, 15).forEach(function (o: any) {
            const tot = calcOfferteTotaal(o);
            lines.push('  - [' + o.nummer + '] ' + o.client_naam + ' | ' + o.status + ' | ' + (o.aantal_gasten || 0) + ' gasten | ' + euro(o.basis_prijs_pp) + '/p.p. | TOTAAL: ' + euro(tot) + ' | ' + o.datum);
        });
    }

    // Facturen
    if (data.facturen && pathname && pathname.startsWith('/facturen')) {
        lines.push('Facturen (' + data.facturen.length + '):');
        lines.push('  Open: ' + data.open_facturen + ' | Open bedrag: ' + euro(data.open_totaal));
        lines.push('  Betaald totaal: ' + euro(data.betaald_totaal));
        lines.push('  Vervallen: ' + data.vervallen_facturen);
        (data.facturen || []).slice(0, 10).forEach(function (f: any) {
            lines.push('  - [' + f.nummer + '] ' + f.client_naam + ' | ' + f.status + ' | verval: ' + (f.vervaldatum || '\u2014'));
        });
    }

    // Gerechten / Menu Ontwikkelaar
    if (data.gangen && pathname && pathname.startsWith('/gerechten')) {
        lines.push('Gangen: ' + (data.gangen || []).map(function (g: any) { return g.naam + ' (' + g.slug + ')'; }).join(', '));
        lines.push('Gerechten totaal: ' + data.totaal);
        const perGang: Record<string, string[]> = {};
        (data.gerechten || []).forEach(function (g: any) {
            if (!perGang[g.gang_slug]) perGang[g.gang_slug] = [];
            perGang[g.gang_slug].push(g.naam);
        });
        Object.keys(perGang).forEach(function (slug) {
            lines.push('  ' + slug + ': ' + perGang[slug].join(', '));
        });
    }

    // Recepten
    if (data.recepten && pathname && pathname.startsWith('/recepten')) {
        lines.push('Recepten (' + data.recepten.length + '):');
        (data.recepten || []).forEach(function (r: any) {
            lines.push('  - ' + r.naam + ' | ' + r.categorie + ' | ' + r.porties + ' porties | preptime: ' + r.preptime + 'min');
            if (r.ingredienten && r.ingredienten.length > 0) {
                lines.push('    Ingredi\u00ebnten: ' + r.ingredienten.slice(0, 6).join(', '));
            }
        });
    }

    // Voorraad
    if (data.inventory && pathname && (pathname.startsWith('/voorraad') || pathname.startsWith('/inkoop'))) {
        lines.push('Voorraad (' + (data.inventory || []).length + ' items):');
        (data.inventory || []).forEach(function (i: any) {
            const status = i.current_stock <= i.min_stock ? ' \u26a0\ufe0f LAAG' : '';
            lines.push('  - ' + i.naam + ': ' + i.current_stock + ' ' + i.unit + ' (min: ' + i.min_stock + ')' + status + (i.purchase_price ? ' | \u20ac' + Number(i.purchase_price).toFixed(2) : ''));
        });
        if (data.laag_count !== undefined) {
            lines.push('Lage voorraad: ' + data.laag_count + ' items');
        }
    }

    // HACCP
    if (data.haccp_logs !== undefined) {
        lines.push('Recente HACCP logs: ' + (data.haccp_logs || []).length);
        (data.haccp_logs || []).slice(0, 5).forEach(function (l: any) {
            lines.push('  - ' + l.product + ' | ' + l.temperatuur + '\u00b0C | ' + (l.created_at || '').slice(0, 16));
        });
        lines.push('Recente events: ' + (data.recent_events || []).map(function (e: any) { return e.name + ' (' + e.date + ')'; }).join(', '));
    }

    // Service
    if (data.vandaag_events !== undefined) {
        if (data.vandaag_events.length > 0) {
            lines.push('Events VANDAAG: ' + data.vandaag_events.map(function (e: any) { return e.name + ' | ' + e.guests + ' gasten'; }).join(', '));
        } else {
            lines.push('Geen events vandaag.');
        }
        lines.push('Gerechten in systeem: ' + (data.gerechten || []).length);
    }

    // Uren
    if (data.uren_logs !== undefined) {
        const totaalUren = (data.uren_logs || []).reduce(function (s: number, l: any) { return s + (l.uren || 0); }, 0);
        lines.push('Uren afgelopen maand: ' + totaalUren + ' uur (' + (data.uren_logs || []).length + ' registraties)');
    }

    // Materieel / Logistiek
    if (data.materieel !== undefined) {
        lines.push('Materieel items: ' + (data.materieel || []).length);
        (data.materieel || []).slice(0, 10).forEach(function (m: any) {
            lines.push('  - ' + m.naam + ' | ' + (m.categorie || '\u2014') + ' | ' + (m.actief !== false ? 'beschikbaar' : 'niet beschikbaar'));
        });
    }
    if (data.komende_events !== undefined) {
        lines.push('Komende events: ' + (data.komende_events || []).map(function (e: any) { return e.name + ' (' + e.date + ', ' + e.guests + ' gasten)'; }).join(', '));
    }

    // Boekhouding
    if (data.kwartaal !== undefined) {
        lines.push('Huidig kwartaal: Q' + data.kwartaal + ' ' + data.jaar);
        const offerteOmzet = (data.offertes || []).reduce(function (s: number, o: any) { return s + calcOfferteTotaal(o); }, 0);
        lines.push(...(data.omzet_tekst || []));
        if (data.yoyDelta) lines.push('Tot en met vandaag vergeleken met dezelfde periode vorig jaar: ' + euro(data.yoyDelta.absoluut) + ' (' + data.yoyDelta.pct + '%)');
        lines.push('Totale offerte pipeline: ' + euro(offerteOmzet) + ' (verwacht, geen omzet)');
    }

    lines.push('--- EINDE LIVE DATA ---');
    return lines.join('\n');
}
/* eslint-enable @typescript-eslint/no-explicit-any */
