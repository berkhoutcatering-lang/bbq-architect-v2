/**
 * Server-only: de rijen achter de kamers. Alleen lezen, en met de rechten van
 * de gebruiker zelf. Alleen het paspoort, het logboek van het onderhoud en welke
 * tellijst proef is staan achter de serversleutel; die geeft de route mee.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { alles } from '@/lib/btwAangifteBronnen';
import {
    AANVRAAGMAIL_KOLOMMEN, LEADS_VANAF_DAGEN, LEAD_KOLOMMEN, aanvragen, offerteRegels, openLeads, telAanmeldingen,
    type Aanvraag, type AanvraagMail, type DagDruk, type LeadRij, type OfferteRegel, type OfferteRij,
} from '@/lib/kantoor/klant/aanvragen';
import { zonderProeflijsten } from '@/lib/kantoor/schaduw';
import { laadKlussen } from '@/lib/kantoor/week/laden';
import { klusVoorstellen, lopendeKlussen } from '@/lib/kantoor/week/week';
import { BON_STAND_KOLOMMEN, telBonnenOpen, type BonStand } from '@/lib/today/bonnenOpen';
import { amsterdamDag } from '@/lib/today/vandaagBlokken';
import { naarContract, type BijsturingRij } from '@/lib/websiteBijsturing';
import { bierBlokken, etalageBlokken, factuurBlokken, keukenBlokken, onderhoudBlokken, ontvangstBlokken, type Bladkamer, type Blok, type BonRij, type InvoerRij, type PaspoortRij } from './blokken';

const DAG_MS = 86_400_000;
const eis = <T,>(r: { data: unknown; error: { message: string } | null }): T[] => { if (r.error) throw new Error(r.error.message); return (r.data ?? []) as T[]; };
type Rijen<T> = PromiseLike<{ data: T[] | null; error: { message: string; code?: string } | null }>;

/* ── Klant ─────────────────────────────────────────────────────────────── */

export interface KlantStand { vandaag: string; aanvragen: Aanvraag[]; voorbij: number; /** Mensen die alleen hun mailadres achterlieten: geen aanvraag. */ aanmeldingen: number; offertes: OfferteRegel[]; leads: LeadRij[]; mist: string[] }

export async function laadKlant(sb: SupabaseClient, orgId: string, nu: Date): Promise<KlantStand> {
    const vandaag = amsterdamDag(nu);
    const [leads, mails, offertes] = await Promise.all([
        alles<LeadRij>((a, b) => sb.from('leads').select(LEAD_KOLOMMEN).eq('organization_id', orgId).gte('created_at', new Date(nu.getTime() - LEADS_VANAF_DAGEN * DAG_MS).toISOString()).order('id').range(a, b) as unknown as Rijen<LeadRij>),
        /* De mail is van de gebruiker zelf; zonder Gmail-koppeling is dit gewoon leeg. */
        alles<AanvraagMail & { mail_concepten: { status: string }[] | null }>((a, b) => sb.from('mail_berichten').select(`${AANVRAAGMAIL_KOLOMMEN}, mail_concepten(status)`).eq('organization_id', orgId)
            .eq('map', 'aanvragen').order('id').range(a, b) as unknown as Rijen<AanvraagMail & { mail_concepten: { status: string }[] | null }>),
        sb.from('offertes').select('id, nummer, client_naam, status, datum, geldig_tot').eq('organization_id', orgId).in('status', ['concept', 'verzonden']).order('id', { ascending: false }).limit(200),
    ]);
    const mist: string[] = [];
    if (leads.error) throw new Error(leads.error.message);
    if (mails.error) { console.error('[klant] mail:', mails.error.message); mist.push('de mail'); }
    if (offertes.error) { console.error('[klant] offertes:', offertes.error.message); mist.push('de offertes'); }

    const dagen = [...new Set(openLeads(leads.data, vandaag).open.map((l) => l.event_datum).filter((d): d is string => !!d))];
    const druk = new Map<string, DagDruk>();
    if (dagen.length) {
        const [events, regels] = await Promise.all([
            sb.from('events').select('name, date, guests, status').eq('organization_id', orgId).is('winkel_moment_id', null).in('date', dagen).limit(500),
            sb.from('winkel_order_regels').select('klaar_op, winkel_orders!inner(id, status)').eq('organization_id', orgId).in('klaar_op', dagen).not('winkel_orders.status', 'in', '(geannuleerd,verlopen,mislukt,afgebroken,wacht)').limit(1_000),
        ]);
        if (events.error || regels.error) { console.error('[klant] agenda:', (events.error ?? regels.error)!.message); mist.push('de agenda'); }
        const orders = new Map<string, Set<number>>();
        for (const r of (regels.data ?? []) as unknown as { klaar_op: string; winkel_orders: { id: number } }[]) orders.set(r.klaar_op, (orders.get(r.klaar_op) ?? new Set()).add(r.winkel_orders.id));
        for (const d of dagen) druk.set(d, {
            events: ((events.data ?? []) as { name: string | null; date: string; guests: number | null; status: string | null }[]).filter((e) => e.date === d && e.status !== 'geannuleerd' && e.status !== 'cancelled').map((e) => `${e.name?.trim() || 'iets zonder naam'}${e.guests ? ` (${e.guests} personen)` : ''}`),
            bestellingen: orders.get(d)?.size ?? 0,
        });
    }
    const uit = aanvragen(leads.data, mails.data.map(({ mail_concepten, ...m }) => ({ ...m, concept: !!mail_concepten?.some((c) => c.status === 'klaar') })), druk, vandaag);
    /* Zonder de agenda weten we niet of er die dag iets staat; dan zeggen we er niets over. */
    const rijen = mist.includes('de agenda') ? uit.rijen.map((r) => ({ ...r, dag: null, dagVol: false })) : uit.rijen;
    const inBeeld = new Set(rijen.map((r) => r.leadId));
    return { vandaag, aanvragen: rijen, voorbij: uit.voorbij, aanmeldingen: telAanmeldingen(leads.data), offertes: offerteRegels((offertes.data ?? []) as OfferteRij[], vandaag), leads: leads.data.filter((l) => inBeeld.has(l.id)), mist };
}

/* ── De andere kamers ──────────────────────────────────────────────────── */

async function factuur(sb: SupabaseClient, orgId: string): Promise<Blok[]> {
    const [laatste, stand] = await Promise.all([
        sb.from('bonnen').select(`winkel, totaal_bedrag, created_at, ${BON_STAND_KOLOMMEN}`).eq('organization_id', orgId).order('created_at', { ascending: false }).limit(6),
        alles<BonStand>((a, b) => sb.from('bonnen').select(BON_STAND_KOLOMMEN).eq('organization_id', orgId).order('id').range(a, b) as unknown as Rijen<BonStand>),
    ]);
    if (stand.error) throw new Error(stand.error.message);
    return factuurBlokken(eis<BonRij>(laatste), telBonnenOpen(stand.data));
}

async function ontvangst(sb: SupabaseClient, svc: SupabaseClient, orgId: string, nu: Date): Promise<Blok[]> {
    const [besteld, invoer, lev] = await Promise.all([
        sb.from('concept_inkoop_orders').select('id, leverancier_id, sent_at, inkoop_order_lines(count)').eq('organization_id', orgId).eq('status', 'sent').gte('sent_at', new Date(nu.getTime() - 14 * DAG_MS).toISOString()).order('sent_at', { ascending: false }).limit(50),
        sb.from('voorraad_invoer').select('id, status, leverancier_naam, datum, geboekt_at, created_at, ketting_id, dossier_id').eq('organization_id', orgId).in('status', ['concept', 'geboekt']).order('created_at', { ascending: false }).limit(200),
        sb.from('leveranciers').select('id, naam').eq('organization_id', orgId),
    ]);
    const naam = new Map(eis<{ id: number; naam: string }>(lev).map((l) => [l.id, l.naam]));
    return ontvangstBlokken(
        eis<{ id: string; leverancier_id: number | null; sent_at: string; inkoop_order_lines: { count: number }[] }>(besteld).map((o) => ({ id: o.id, naam: naam.get(o.leverancier_id ?? -1) ?? 'Leverancier onbekend', sent_at: o.sent_at, regels: o.inkoop_order_lines[0]?.count ?? 0 })),
        /* Wat het kantoor op proef klaarzette, staat al als vraag bij de factuur; hier zou je het een tweede keer tellen. */
        await zonderProeflijsten(svc, orgId, eis<InvoerRij & { ketting_id: string | null; dossier_id: string | null }>(invoer)),
    );
}

async function keuken(sb: SupabaseClient, orgId: string, nu: Date): Promise<Blok[]> {
    const vandaag = amsterdamDag(nu);
    const { orders, taken } = await laadKlussen(sb, orgId, vandaag);
    /* Alleen klussen van bestellingen die nog komen: anders blijft een klus van een opgehaalde of geannuleerde bestelling rood staan. */
    return keukenBlokken(lopendeKlussen(orders, taken), klusVoorstellen(orders, taken, vandaag).length, vandaag);
}

async function etalage(sb: SupabaseClient, orgId: string, nu: Date): Promise<Blok[]> {
    const paginas = () => sb.from('winkel_producten').select('id, naam', { count: 'exact' }).eq('organization_id', orgId).eq('actief', true);
    const [live, klaar, bij] = await Promise.all([
        paginas().eq('pagina_status', 'live').limit(1),
        paginas().neq('pagina_status', 'live').not('foto', 'is', null).order('updated_at', { ascending: false }).limit(6),
        sb.from('website_bijsturing').select('sluiting_reden, sluiting_tot, sluiting_actief, weekaanbod_van, weekaanbod_tot, weekaanbod_titel, weekaanbod_tekst, weekaanbod_producten, uitverkocht').eq('organization_id', orgId).maybeSingle(),
    ]);
    if (live.error || bij.error) throw new Error((live.error ?? bij.error)!.message);
    /* Dezelfde vertaling als de site krijgt: een sluiting die voorbij is, telt niet meer. */
    const contract = naarContract(bij.data as BijsturingRij | null, [], nu);
    return etalageBlokken({ live: live.count ?? 0, klaar: eis<{ id: string; naam: string }>(klaar), klaarTotaal: klaar.count ?? 0, dicht: contract.sluiting, uitverkocht: contract.uitverkocht });
}

async function bierkenner(svc: SupabaseClient, orgId: string): Promise<Blok[]> {
    const rijen = eis<{ product_id: string; vakjes: PaspoortRij['vakjes']; updated_at: string; winkel_producten: { naam: string } | null }>(
        await svc.from('product_paspoort').select('product_id, vakjes, updated_at, winkel_producten(naam)').eq('organization_id', orgId).limit(1_000));
    return bierBlokken(rijen.map((r) => ({ product_id: r.product_id, vakjes: r.vakjes, updated_at: r.updated_at, naam: r.winkel_producten?.naam ?? 'Product zonder naam' })));
}

async function onderhoud(svc: SupabaseClient, orgId: string, nu: Date): Promise<Blok[]> {
    const { leesKoppelingen, leesLogboek, maakBolletjes } = await import('@/lib/onderhoud/server');
    const maandBegin = `${amsterdamDag(nu).slice(0, 7)}-01`;
    const [koppel, logboek, kosten] = await Promise.all([
        leesKoppelingen(svc), leesLogboek(svc, nu),
        alles<{ cost_eur_cents: number | null }>((a, b) => svc.from('ai_usage').select('cost_eur_cents').eq('organization_id', orgId).gte('created_at', `${maandBegin}T00:00:00Z`).order('id').range(a, b) as unknown as Rijen<{ cost_eur_cents: number | null }>),
    ]);
    if (kosten.error) throw new Error(kosten.error.message);
    if (koppel.gelezen === false) throw new Error('de koppelingen waren niet te lezen');
    return onderhoudBlokken({
        koppelingen: koppel.koppelingen, op: koppel.op, bolletjes: maakBolletjes(logboek, nu),
        maandEur: kosten.data.reduce((s, k) => s + Number(k.cost_eur_cents ?? 0), 0) / 100,
        maand: new Intl.DateTimeFormat('nl-NL', { timeZone: 'Europe/Amsterdam', month: 'long' }).format(nu),
    });
}

/** `svc` alleen voor ontvangst (welke tellijst is proef), bierkenner en onderhoud. */
export async function laadBlad(id: Bladkamer, o: { sb: SupabaseClient; svc: SupabaseClient | null; orgId: string; nu: Date }): Promise<Blok[]> {
    if (id === 'factuur') return factuur(o.sb, o.orgId);
    if (id === 'keuken') return keuken(o.sb, o.orgId, o.nu);
    if (id === 'etalage') return etalage(o.sb, o.orgId, o.nu);
    if (!o.svc) throw new Error('serversleutel ontbreekt');
    if (id === 'ontvangst') return ontvangst(o.sb, o.svc, o.orgId, o.nu);
    return id === 'bierkenner' ? bierkenner(o.svc, o.orgId) : onderhoud(o.svc, o.orgId, o.nu);
}
