// Wat de souschef mag opzoeken in BBQ Architect. Alleen lezen, altijd met een
// filter op de eigen organisatie, en elk antwoord zegt waar het vandaan komt.
import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { formatEur } from '@/lib/format';
import { effectieveKostprijsPP, kostprijsBron } from '@/lib/gerecht-kosten';
import { alles, type Antwoord } from '@/lib/alles';
import { ONLINE_KOLOMMEN, onlinePerDag, onlineVanaf, type OnlineBetaling } from '@/lib/today/vandaagBlokken';
import { cadeaubonVanRegels, dagTotalen, type BonRij } from '@/lib/toonbank/overzicht';
import type { ArtikelInfo } from './bestelling';
import type { ProductInfo } from './gereedschap';
import type { ReceptBron, ReceptKaart } from './kaarten';
import { amsterdamDatum, amsterdamIso, dagenTussen, plusDag, vandaagNog } from './tijd';
import { besteNamen, zoekBegins, type BekendeNaam } from './namen';
import { bundel, type Plank } from './werklijst';

type Sb = SupabaseClient;
export interface Bron { tabel: string; van?: string; tot?: string; regels: number }

const euro = (centen: number) => formatEur(centen / 100).replace(/\s/g, ' ');
const zoekPatroon = (t: string) => `%${t.replace(/[%_\\]/g, ' ').trim()}%`;

/* ── Omzet ──────────────────────────────────────────────────────────────── */

export interface DagOmzet { datum: string; omzet_incl_cents: number; aantal_bonnen: number; pin_cents: number; contant_cents: number; cadeaubon_cents: number; /** Zit al in omzet_incl_cents, niet in pin en contant. */ webshop_cents: number }

/** Elke dag van van t/m tot, ook zonder verkoop: de Toonbank (dagTotalen) plus wat er van de webshop betaald is, net als de voordeur. */
export function omzetPerDag(bonnen: (BonRij & { bedrijfsdag: string })[], van: string, tot: string, online: readonly OnlineBetaling[] = []): DagOmzet[] {
    const uit: DagOmzet[] = [], web = onlinePerDag(online);
    for (let d = van; d <= tot; d = plusDag(d, 1)) {
        const t = dagTotalen(bonnen.filter((b) => b.bedrijfsdag === d));
        const webshop_cents = web.filter((o) => o.dag === d).reduce((s, o) => s + o.cents, 0);
        uit.push({ datum: d, omzet_incl_cents: t.omzet_incl_cents + webshop_cents, aantal_bonnen: t.aantal_bonnen, pin_cents: t.pin_cents, contant_cents: t.contant_cents, cadeaubon_cents: t.cadeaubon_cents, webshop_cents });
    }
    return uit;
}

const BON_KOLOMMEN = 'id, bedrijfsdag, soort, status, totaal_cents, afronding_cents, omzet_incl_cents, btw, statiegeld_cents, order_rest_cents, korting_cents, pin_cents, contant_cents, toonbank_bon_regels(soort, betaalmethode, bedrag_cents)';

async function bonnenVan(sb: Sb, orgId: string, van: string, tot: string) {
    type Bon = BonRij & { bedrijfsdag: string; toonbank_bon_regels: { soort: string; betaalmethode: string | null; bedrag_cents: number }[] };
    const { data, error } = await alles<Bon>((a, b) => sb.from('toonbank_bonnen').select(BON_KOLOMMEN)
        .eq('organization_id', orgId).gte('bedrijfsdag', van).lte('bedrijfsdag', tot).order('id').range(a, b) as unknown as Antwoord<Bon>);
    if (error) throw new Error(error.message);
    return data
        .map((b) => ({ ...b, cadeaubon_cents: cadeaubonVanRegels(b.toonbank_bon_regels ?? []) }));
}

/** Webshop-bestellingen waar in deze periode op betaald is; een dag ruimer opgehaald, de rekenregel kiest de Nederlandse dag. */
async function onlineVan(sb: Sb, orgId: string, van: string): Promise<OnlineBetaling[]> {
    const { data, error } = await alles<OnlineBetaling>((a, b) => sb.from('winkel_orders').select(ONLINE_KOLOMMEN)
        .eq('organization_id', orgId).or(onlineVanaf(`${plusDag(van, -1)}T00:00:00Z`)).order('id').range(a, b) as unknown as Antwoord<OnlineBetaling>);
    if (error) throw new Error(error.message);
    return data;
}

export async function laadOmzet(sb: Sb, orgId: string, van: string, tot: string) {
    const [bonnen, online] = await Promise.all([bonnenVan(sb, orgId, van, tot), onlineVan(sb, orgId, van)]);
    const dagen = omzetPerDag(bonnen, van, tot, online);
    const totaal = dagen.reduce((s, d) => s + d.omzet_incl_cents, 0);
    return {
        dagen: dagen.map((d) => ({ ...d, omzet: euro(d.omzet_incl_cents) })),
        totaal_cents: totaal,
        totaal: euro(totaal),
        uitleg: 'Omzet met btw van de Toonbank-kassa plus wat er van webshop-bestellingen betaald is (webshop_cents), net als op de voordeur. Facturen en de oude kassa van vóór de Toonbank zitten er niet in; vraag voor het hele plaatje, of voor maanden van vóór de Toonbank, jaaromzet.',
        bron: { tabel: 'toonbank_bonnen, winkel_orders', van, tot, regels: bonnen.length } satisfies Bron,
    };
}

/* ── Bestellingen ──────────────────────────────────────────────────────── */

interface BestelRij {
    artikel_id: string | null; naam: string; aantal: number; klaar_op: string; opgehaald_at: string | null; prijs_volgt: boolean | null; toelichting: string | null;
    winkel_orders: { id: number; nummer: string; contact_naam: string | null; contact_telefoon: string | null; opmerking: string | null; status: string; bron: string | null };
}

async function bestelRijen(sb: Sb, orgId: string, van: string, tot: string): Promise<BestelRij[]> {
    const { data, error } = await sb.from('winkel_order_regels')
        .select('artikel_id, naam, aantal, klaar_op, opgehaald_at, prijs_volgt, toelichting, winkel_orders!inner(id, nummer, contact_naam, contact_telefoon, opmerking, status, bron)')
        .eq('organization_id', orgId).gte('klaar_op', van).lte('klaar_op', tot)
        .not('winkel_orders.status', 'in', '(geannuleerd,verlopen)')
        .order('klaar_op').limit(2000);
    if (error) throw new Error(error.message);
    return (data ?? []) as unknown as BestelRij[];
}

export async function laadBestellingen(sb: Sb, orgId: string, van: string, tot: string) {
    const rijen = await bestelRijen(sb, orgId, van, tot);
    const per = new Map<number, { nummer: string; naam: string; telefoon: string; ophaaldag: string; wens: string; bron: string; opgehaald: boolean; regels: { naam: string; aantal: number; toelichting: string; prijs_volgt: boolean }[] }>();
    for (const r of rijen) {
        const o = r.winkel_orders;
        let b = per.get(o.id);
        if (!b) {
            b = { nummer: o.nummer, naam: o.contact_naam ?? '', telefoon: o.contact_telefoon ?? '', ophaaldag: r.klaar_op, wens: o.opmerking ?? '', bron: o.bron ?? 'website', opgehaald: true, regels: [] };
            per.set(o.id, b);
        }
        if (!r.opgehaald_at) b.opgehaald = false;
        b.regels.push({ naam: r.naam, aantal: r.aantal, toelichting: r.toelichting ?? '', prijs_volgt: !!r.prijs_volgt });
    }
    return { bestellingen: [...per.values()], bron: { tabel: 'winkel_orders + winkel_order_regels', van, tot, regels: rijen.length } satisfies Bron };
}

/* ── Werklijst van één dag ─────────────────────────────────────────────── */

async function plankenVoor(sb: Sb, orgId: string, artikelIds: string[]): Promise<Plank[]> {
    if (artikelIds.length === 0) return [];
    const { data, error } = await sb.from('winkel_artikel_slots')
        .select('artikel_id, naam, hoeveelheid, eenheid, volgorde, winkel_artikelen!inner(naam)')
        .eq('organization_id', orgId).in('artikel_id', artikelIds).order('volgorde');
    if (error) throw new Error(error.message);
    const per = new Map<string, Plank>();
    for (const s of (data ?? []) as unknown as { artikel_id: string; naam: string; hoeveelheid: number; eenheid: string; winkel_artikelen: { naam: string } }[]) {
        const p = per.get(s.artikel_id) ?? { artikel_id: s.artikel_id, naam: s.winkel_artikelen.naam, vakken: [] };
        p.vakken.push({ naam: s.naam, hoeveelheid: Number(s.hoeveelheid), eenheid: s.eenheid });
        per.set(s.artikel_id, p);
    }
    return [...per.values()];
}

export interface Klus { id: number; tekst: string; klaar: boolean; tijd: string | null; gerecht_id: string | null; component_id: number | null; recipe_step_id: string | null }

async function klussenVan(sb: Sb, orgId: string, dag: string): Promise<Klus[]> {
    const { data, error } = await sb.from('prep_tasks')
        .select('id, text, done, status, scheduled_at, gerecht_id, component_id, recipe_step_id')
        .eq('organization_id', orgId)
        .gte('scheduled_at', amsterdamIso(dag, '00:00')).lt('scheduled_at', amsterdamIso(plusDag(dag, 1), '00:00'))
        .order('scheduled_at').limit(200);
    if (error) throw new Error(error.message);
    return (data ?? []).map((t) => ({
        id: t.id as number,
        tekst: (t.text as string | null) ?? '',
        klaar: !!t.done || t.status === 'done',
        tijd: t.scheduled_at ? new Intl.DateTimeFormat('nl-NL', { timeZone: 'Europe/Amsterdam', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(t.scheduled_at as string)) : null,
        gerecht_id: (t.gerecht_id as string | null) ?? null,
        component_id: (t.component_id as number | null) ?? null,
        recipe_step_id: (t.recipe_step_id as string | null) ?? null,
    }));
}

export async function laadWerklijst(sb: Sb, orgId: string, dag: string) {
    const [rijen, klussen, notities] = await Promise.all([bestelRijen(sb, orgId, dag, dag), klussenVan(sb, orgId, dag), notitieRijen(sb, orgId)]);
    const artikelIds = [...new Set(rijen.map((r) => r.artikel_id).filter((x): x is string => !!x))];
    const planken = await plankenVoor(sb, orgId, artikelIds);
    const plankIds = new Set(planken.map((p) => p.artikel_id));
    const snijlijst = bundel({
        planken,
        bonnen: rijen.filter((r) => r.artikel_id && plankIds.has(r.artikel_id))
            .map((r) => ({ nummer: r.winkel_orders.nummer, naam: r.winkel_orders.contact_naam ?? '', artikel_id: r.artikel_id as string, personen: r.aantal, wens: r.winkel_orders.opmerking ?? '' })),
    });
    const ophalen = (await laadBestellingen(sb, orgId, dag, dag)).bestellingen;
    return {
        dag,
        ophalen,
        snijlijst,
        klussen,
        notities: vandaagNog(notities, dag).map((n) => ({ tekst: n.tekst, herinner_at: n.herinner_at })),
        bron: { tabel: 'winkel_orders, winkel_artikel_slots, prep_tasks, notities', van: dag, tot: dag, regels: rijen.length + klussen.length } satisfies Bron,
    };
}

/* ── Recepten ──────────────────────────────────────────────────────────── */

const NUMMER = /^\s*(?:\d+\s*[.):-]|[-•*–])\s*/;

/** Tekst van een recept → stappen: één per regel, of per zin als het één alinea is. */
export function stappenUitTekst(tekst: string | null | undefined): string[] {
    const t = String(tekst ?? '').trim();
    if (!t) return [];
    const regels = t.split(/\r?\n/).map((r) => r.replace(NUMMER, '').trim()).filter(Boolean);
    if (regels.length > 1) return regels;
    return regels[0].split(/(?<=[.!?])\s+(?=[A-Z0-9ÀÉÈËÏÖÜ])/).map((z) => z.trim()).filter(Boolean);
}

interface StapRij { step_order: number; tekst: string | null; actie: string | null; hoeveelheid: number | null; eenheid: string | null; temp_doel_c: number | null }

export function receptUitRijen(kop: Omit<ReceptKaart, 'soort' | 'stappen'>, rijen: StapRij[], tekst: string | null): ReceptKaart {
    const uitRijen = [...rijen].sort((a, b) => a.step_order - b.step_order).map((r) => {
        let t = (r.tekst ?? r.actie ?? '').trim();
        if (r.hoeveelheid != null) t += ` (${String(r.hoeveelheid).replace('.', ',')}${r.eenheid ? ' ' + r.eenheid : ''})`;
        if (r.temp_doel_c != null) t += ` tot ${String(r.temp_doel_c).replace('.', ',')} °C`;
        return t;
    }).filter(Boolean);
    const stappen = uitRijen.length ? uitRijen : stappenUitTekst(tekst);
    return { soort: 'recept', ...kop, stappen: stappen.map((tekst, i) => ({ nr: i + 1, tekst })) };
}

function woorden(tekst: string): string[] {
    const t = tekst.trim();
    return [t, ...t.split(/\s+/).filter((w) => w.length >= 4 && w !== t)];
}

export async function zoekRecept(sb: Sb, orgId: string, tekst: string) {
    for (const w of woorden(tekst)) {
        const p = zoekPatroon(w);
        const [g, c, r] = await Promise.all([
            sb.from('gerechten').select('id, naam, bereidingswijze').eq('organization_id', orgId).ilike('naam', p).limit(8),
            sb.from('components').select('id, name, preparation_steps').eq('organization_id', orgId).ilike('name', p).limit(8),
            sb.from('recepten').select('id, naam, instructies').eq('organization_id', orgId).ilike('naam', p).limit(8),
        ]);
        const gIds = (g.data ?? []).map((x) => x.id as string);
        const cIds = (c.data ?? []).map((x) => x.id as number);
        const [gs, cs] = await Promise.all([
            gIds.length ? sb.from('recipe_steps').select('gerecht_id').eq('organization_id', orgId).in('gerecht_id', gIds) : Promise.resolve({ data: [] as { gerecht_id: string }[] }),
            cIds.length ? sb.from('recipe_steps').select('component_id').eq('organization_id', orgId).in('component_id', cIds) : Promise.resolve({ data: [] as { component_id: number }[] }),
        ]);
        const telG = (id: string) => (gs.data ?? []).filter((s) => s.gerecht_id === id).length;
        const telC = (id: number) => (cs.data ?? []).filter((s) => s.component_id === id).length;
        const treffers = [
            ...(r.data ?? []).map((x) => ({ id: String(x.id), bron: 'recept' as ReceptBron, naam: x.naam as string, heeft_stappen: !!String(x.instructies ?? '').trim() })),
            ...(g.data ?? []).map((x) => ({ id: x.id as string, bron: 'gerecht' as ReceptBron, naam: x.naam as string, heeft_stappen: telG(x.id as string) > 0 || !!String(x.bereidingswijze ?? '').trim() })),
            ...(c.data ?? []).map((x) => ({ id: String(x.id), bron: 'component' as ReceptBron, naam: x.name as string, heeft_stappen: telC(x.id as number) > 0 || (Array.isArray(x.preparation_steps) && x.preparation_steps.length > 0) })),
        ];
        if (treffers.length) return { treffers, gezocht_op: w, bron: { tabel: 'recepten, gerechten, components', regels: treffers.length } satisfies Bron };
    }
    return { treffers: [], gezocht_op: tekst, bron: { tabel: 'recepten, gerechten, components', regels: 0 } satisfies Bron };
}

function stapTekst(s: unknown): string {
    if (typeof s === 'string') return s;
    if (s && typeof s === 'object') {
        const o = s as Record<string, unknown>;
        return String(o.tekst ?? o.text ?? o.step ?? o.instructie ?? o.beschrijving ?? '');
    }
    return '';
}

function ingredientTekst(i: unknown): string {
    if (typeof i === 'string') return i;
    if (i && typeof i === 'object') {
        const o = i as Record<string, unknown>;
        const naam = String(o.naam ?? o.name ?? '').trim();
        const h = o.hoeveelheid ?? o.quantity ?? o.amount;
        const e = o.eenheid ?? o.unit ?? '';
        return [h != null && h !== '' ? String(h).replace('.', ',') : '', e, naam].map((x) => String(x).trim()).filter(Boolean).join(' ');
    }
    return '';
}

export async function laadRecept(sb: Sb, orgId: string, id: string, bron: ReceptBron): Promise<ReceptKaart | null> {
    if (bron === 'recept') {
        const { data } = await sb.from('recepten').select('id, naam, categorie, porties, ingredienten, instructies, notitie').eq('organization_id', orgId).eq('id', Number(id)).maybeSingle();
        if (!data) return null;
        const onder = [data.categorie, data.porties ? `${data.porties} porties` : null, data.notitie].filter(Boolean).join(' · ') || null;
        const ingr = Array.isArray(data.ingredienten) ? data.ingredienten.map(ingredientTekst).filter(Boolean) : [];
        return receptUitRijen({ id: String(data.id), bron, naam: data.naam as string, ondertitel: onder, ingredienten: ingr }, [], data.instructies as string | null);
    }
    const kolom = bron === 'gerecht' ? 'gerecht_id' : 'component_id';
    const stappen = sb.from('recipe_steps').select('step_order, tekst, actie, hoeveelheid, eenheid, temp_doel_c').eq('organization_id', orgId).eq(kolom, bron === 'gerecht' ? id : Number(id));
    if (bron === 'gerecht') {
        const [{ data: g }, { data: s }] = await Promise.all([
            sb.from('gerechten').select('id, naam, porties, ingredienten, bereidingswijze').eq('organization_id', orgId).eq('id', id).maybeSingle(),
            stappen,
        ]);
        if (!g) return null;
        return receptUitRijen({ id: g.id as string, bron, naam: g.naam as string, ondertitel: g.porties ? `${g.porties} porties` : null, ingredienten: ((g.ingredienten as string[] | null) ?? []).filter(Boolean) }, (s ?? []) as StapRij[], g.bereidingswijze as string | null);
    }
    const [{ data: c }, { data: s }] = await Promise.all([
        sb.from('components').select('id, name, base_quantity, base_unit, ingredients, preparation_steps').eq('organization_id', orgId).eq('id', Number(id)).maybeSingle(),
        stappen,
    ]);
    if (!c) return null;
    const prep = Array.isArray(c.preparation_steps) ? c.preparation_steps.map(stapTekst).filter(Boolean).join('\n') : null;
    const ingr = Array.isArray(c.ingredients) ? c.ingredients.map(ingredientTekst).filter(Boolean) : [];
    const onder = c.base_quantity ? `${String(c.base_quantity).replace('.', ',')} ${c.base_unit ?? ''}`.trim() : null;
    return receptUitRijen({ id: String(c.id), bron, naam: c.name as string, ondertitel: onder, ingredienten: ingr }, (s ?? []) as StapRij[], prep);
}

/* ── Kostprijs, voorraad, agenda ───────────────────────────────────────── */

export async function laadKostprijs(sb: Sb, orgId: string, gerechtTekst: string) {
    const { data, error } = await sb.from('gerechten').select('naam, verkoopprijs, total_cost_cents, kostprijs_pp, porties')
        .eq('organization_id', orgId).ilike('naam', zoekPatroon(gerechtTekst)).limit(8);
    if (error) throw new Error(error.message);
    const gerechten = (data ?? []).map((g) => {
        const herkomst = kostprijsBron(g);
        const kp = herkomst === 'geen' ? null : effectieveKostprijsPP(g);
        return {
            naam: g.naam as string,
            kostprijs_per_portie: kp == null ? 'Nog geen kostprijs' : euro(Math.round(kp * 100)),
            herkomst_kostprijs: { componenten: 'opgeteld uit de onderdelen', voorraad: 'uit de voorraad', handmatig: 'met de hand ingevuld', geen: 'onbekend' }[herkomst],
            verkoopprijs: g.verkoopprijs != null && Number(g.verkoopprijs) > 0 ? euro(Math.round(Number(g.verkoopprijs) * 100)) : 'geen verkoopprijs ingevuld',
        };
    });
    return { gerechten, bron: { tabel: 'gerechten', regels: gerechten.length } satisfies Bron };
}

export async function laadVoorraad(sb: Sb, orgId: string, tekst: string) {
    const p = zoekPatroon(tekst);
    const [w, k] = await Promise.all([
        sb.from('winkel_producten').select('naam, voorraad, eenheid, drempel, par_niveau, actief').eq('organization_id', orgId).ilike('naam', p).limit(15),
        sb.from('components').select('name, leverancier_naam, pack_price_cents, pack_quantity, pack_unit').eq('organization_id', orgId).ilike('name', p).limit(15),
    ]);
    if (w.error) throw new Error(w.error.message);
    const winkel = (w.data ?? []).map((x) => ({
        naam: x.naam as string,
        voorraad: x.voorraad == null ? 'niet bijgehouden' : `${x.voorraad} ${x.eenheid ?? ''}`.trim(),
        bijna_op: x.voorraad != null && x.drempel != null && Number(x.voorraad) <= Number(x.drempel),
        actief: !!x.actief,
    }));
    const keuken = (k.data ?? []).map((x) => ({
        naam: x.name as string,
        leverancier: (x.leverancier_naam as string | null) ?? 'onbekend',
        inkoop: x.pack_price_cents ? `${euro(x.pack_price_cents as number)} per ${String(x.pack_quantity ?? '').replace('.', ',')} ${x.pack_unit ?? ''}`.trim() : 'onbekend',
    }));
    return { winkel, keuken, uitleg: 'winkel = voorraad in de winkel; keuken = ingrediënten (geen tellingen, alleen inkoop).', bron: { tabel: 'winkel_producten, components', regels: winkel.length + keuken.length } satisfies Bron };
}

export async function laadAgenda(sb: Sb, orgId: string, van: string, tot: string) {
    const { data, error } = await sb.from('events')
        .select('id, name, date, start_time, end_time, location, guests, status, client_naam, notitie')
        .eq('organization_id', orgId).gte('date', van).lte('date', tot).order('date').limit(100);
    if (error) throw new Error(error.message);
    return { events: data ?? [], bron: { tabel: 'events', van, tot, regels: (data ?? []).length } satisfies Bron };
}

/* ── Notities ──────────────────────────────────────────────────────────── */

interface NotitieRij { id: string; tekst: string; herinner_at: string | null; status: string; gedaan_at: string | null }

async function notitieRijen(sb: Sb, orgId: string): Promise<NotitieRij[]> {
    const zeven = new Date(Date.now() - 7 * 86_400_000).toISOString();
    const { data, error } = await sb.from('notities').select('id, tekst, herinner_at, status, gedaan_at')
        .eq('organization_id', orgId).or(`status.eq.open,gedaan_at.gt.${zeven}`)
        .order('herinner_at', { ascending: true, nullsFirst: false }).limit(200);
    if (error) throw new Error(error.message);
    return (data ?? []) as NotitieRij[];
}

export async function laadNotities(sb: Sb, orgId: string) {
    const rijen = await notitieRijen(sb, orgId);
    return { notities: rijen.map((n) => ({ tekst: n.tekst, herinner_at: n.herinner_at, status: n.status })), bron: { tabel: 'notities', regels: rijen.length } satisfies Bron };
}

/* ── Artikelen voor een bestelling ─────────────────────────────────────── */

/** Lege tekst = alle artikelen (ook die uit staan, voor de waarschuwing); anders hooguit 40 actieve treffers. */
export async function zoekArtikelen(sb: Sb, orgId: string, tekst: string): Promise<ArtikelInfo[]> {
    let q = sb.from('winkel_artikelen').select('slug, naam, actief, prijs_cents, verkoop_per, kiloprijs_cents, btw_pct, minimum')
        .eq('organization_id', orgId).neq('slug', 'op-maat');
    q = tekst.trim() ? q.eq('actief', true).ilike('naam', zoekPatroon(tekst)).limit(40) : q.limit(1000);
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    return (data ?? []).map((a) => ({
        slug: a.slug as string, naam: a.naam as string, actief: !!a.actief, prijs_cents: (a.prijs_cents as number | null) ?? null,
        verkoop_per: a.verkoop_per === 'kg' ? 'kg' : 'stuk', kiloprijs_cents: (a.kiloprijs_cents as number | null) ?? null,
        btw_pct: Number(a.btw_pct ?? 9), minimum: Number(a.minimum ?? 1),
    }));
}

/* ── Producten uit de winkel, voor een productfoto ─────────────────────── */

const PRODUCT_VELDEN = 'id, naam, type, slug, foto, pagina_status';
type ProductRij = { id: string; naam: string; type: string; slug: string | null; foto: unknown; pagina_status: string | null };
const naarProduct = (p: ProductRij): ProductInfo => ({ id: p.id, naam: p.naam, type: p.type, slug: p.slug, heeftFoto: p.foto != null, opSite: p.pagina_status === 'live' });

/** Hooguit 20 actieve producten waarvan de naam de tekst bevat, op naam gesorteerd. */
export async function zoekProducten(sb: Sb, orgId: string, tekst: string) {
    const { data, error } = await sb.from('winkel_producten').select(PRODUCT_VELDEN)
        .eq('organization_id', orgId).eq('actief', true).ilike('naam', zoekPatroon(tekst)).order('naam').limit(20);
    if (error) throw new Error(error.message);
    const producten = ((data ?? []) as ProductRij[]).map(naarProduct).map((p) => ({ id: p.id, naam: p.naam, soort: p.type, heeft_foto: p.heeftFoto, op_website: p.opSite }));
    return { producten, ...(producten.length ? {} : { uitleg: 'Niets gevonden. Probeer een korter deel van de naam.' }), bron: { tabel: 'winkel_producten', regels: producten.length } satisfies Bron };
}

export async function laadProductInfo(sb: Sb, orgId: string, id: string): Promise<ProductInfo | null> {
    const { data, error } = await sb.from('winkel_producten').select(PRODUCT_VELDEN).eq('organization_id', orgId).eq('id', id).maybeSingle();
    if (error) throw new Error(error.message);
    return data ? naarProduct(data as ProductRij) : null;
}

/* ── Schermen ──────────────────────────────────────────────────────────── */

export async function laadSchermStand(sb: Sb, orgId: string) {
    const { data, error } = await sb.from('schermen').select('id, naam, laatst_gezien_at, scherm_stand(weergave, verwijzing, gezet_at)')
        .eq('organization_id', orgId).order('naam');
    if (error) throw new Error(error.message);
    return { schermen: data ?? [], bron: { tabel: 'schermen, scherm_stand', regels: (data ?? []).length } satisfies Bron };
}

/* ── De strook bovenaan de telefoon ────────────────────────────────────── */

export async function laadVandaagStrook(sb: Sb, orgId: string, nu: Date): Promise<{ ophalen: number; teDoen: number; omzetCents: number | null }> {
    const dag = amsterdamDatum(nu);
    const [rijen, klussen, notities, omzet] = await Promise.all([
        bestelRijen(sb, orgId, dag, dag).catch(() => [] as BestelRij[]),
        klussenVan(sb, orgId, dag).catch(() => [] as Klus[]),
        notitieRijen(sb, orgId).catch(() => [] as NotitieRij[]),
        Promise.all([bonnenVan(sb, orgId, dag, dag), onlineVan(sb, orgId, dag)]).then(([b, o]) => omzetPerDag(b, dag, dag, o)[0].omzet_incl_cents).catch(() => null),
    ]);
    return {
        ophalen: new Set(rijen.filter((r) => !r.opgehaald_at).map((r) => r.winkel_orders.id)).size,
        teDoen: klussen.filter((k) => !k.klaar).length + vandaagNog(notities, dag).length,
        omzetCents: omzet,
    };
}

/** Hoeveel dagen een periode beslaat (voor de grens van 62 dagen). */
export function periodeDagen(van: string, tot: string): number {
    return dagenTussen(van, tot) + 1;
}

/* ── Klantnamen die lijken op een briefje ──────────────────────────────── */

/** Klanten en eerdere bestellingen met een naam die begint zoals een gelezen woord; daarna gerangschikt op gelijkenis. */
export async function zoekKlanten(sb: Sb, orgId: string, tekst: string) {
    const begins = zoekBegins(tekst);
    if (!begins.length) return { namen: [], bron: { tabel: 'klanten + winkel_orders', regels: 0 } satisfies Bron };
    const of = (kolom: string) => begins.map((b) => `${kolom}.ilike.%${b.replace(/[%_\\,()]/g, '')}%`).join(',');
    const [k, o] = await Promise.all([
        sb.from('klanten').select('naam, telefoon').eq('organization_id', orgId).or(of('naam')).limit(200),
        sb.from('winkel_orders').select('contact_naam, contact_telefoon, created_at').eq('organization_id', orgId).or(of('contact_naam'))
            .order('created_at', { ascending: false }).limit(300),
    ]);
    if (k.error) throw new Error(k.error.message);
    if (o.error) throw new Error(o.error.message);
    const kandidaten: BekendeNaam[] = [
        ...(k.data ?? []).map((r) => ({ naam: String(r.naam ?? ''), telefoon: (r.telefoon as string | null) || null, bron: 'klanten' as const, laatst: null })),
        ...(o.data ?? []).map((r) => ({ naam: String(r.contact_naam ?? ''), telefoon: (r.contact_telefoon as string | null) || null, bron: 'bestelling' as const, laatst: String(r.created_at ?? '').slice(0, 10) || null })),
    ];
    const namen = besteNamen(tekst, kandidaten);
    return { namen, bron: { tabel: 'klanten + winkel_orders', regels: kandidaten.length } satisfies Bron };
}
