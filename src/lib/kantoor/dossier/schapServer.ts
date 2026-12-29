/**
 * Van telling naar schap (SCHAP-01): de vraag klaarleggen, zijn wijziging verwerken en het ja uitvoeren.
 *
 * Volgorde: legSchapVoor VÓÓR het boeken (boeken zet de nieuwe inkoopprijs over de oude heen), dan boeken, dan zetSchap.
 * Wat er gevraagd wordt bepaalt schap.ts; hier wordt alleen gelezen en bewaard. Zetten doet kantoor_schap_zet, in één keer.
 * Elk voorstel wordt telkens vers uit de database gemaakt, met daaroverheen wat Mathijs zelf koos. Een oud voorstel gaat nooit
 * terug: dan valt een prijs of btw die intussen veranderde niet op.
 *
 * Eén vraag per levering tegelijk, onder schap#<ronde>. Wat bij het ja bleef liggen, komt één keer terug in de volgende ronde.
 * Deed een ronde niets en is er niets veranderd, dan komt er geen nieuwe: anders blijft dezelfde vraag terugkomen.
 *
 * sb is de server-verbinding. Wie aanroept kijkt eerst of het de eigenaar is: hier staan inkoopprijzen in.
 * Een storing gooit; nog eens aanroepen is altijd veilig.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { alles } from '@/lib/alles';
import { leesMarkt } from '../publiceren/markt';
import { uitpakStand } from '../schaduw';
import type { Lezing, Natelling } from './lees';
import { OpslagFout, vraagBesluit, wijzigBesluit, zetTaak, type Voorstel } from './opslag';
import type { Status } from './register';
import { keuzeKwijt, maakSchapvoorstel, neemKeuzesOver, schapkaart, schapvraag, vaknaam, wijzigRegel, zelfdeProduct, zelfdeVoorstel, type EigenArtikel, type Leverregel, type Schapinvoer, type Schapkaart, type Schapuitslag, type Schapvoorstel, type Winkelproduct, type Wijziging } from './schap';
import { leesVerpakkingAkkoord } from './telling';

const eis = <T>(r: { data: unknown; error: { message: string } | null }, wat: string): T => { if (r.error) throw new Error(`${wat} lezen: ${r.error.message}`); return (r.data ?? null) as T; };
const getal = (w: unknown) => (w === null || w === undefined ? null : Number(w));

/** Een lange lijst nummers past niet in één vraag. */
async function per100<T>(ids: string[], wat: string, vraag: (deel: string[]) => PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T[]> {
    const delen = Array.from({ length: Math.ceil(ids.length / 100) }, (_, i) => ids.slice(i * 100, i * 100 + 100));
    return (await Promise.all(delen.map(async (d) => eis<T[] | null>(await vraag(d), wat) ?? []))).flat();
}

/* ---------- Hoe het er nu bij staat ---------- */

export interface Afdeling { id: string; naam: string }
interface Stand extends Omit<Schapinvoer, 'vorig'> { dossierId: string; geboekt: boolean; afdelingen: Afdeling[] }
interface Kop { status: string; dossier_id: string | null; ketting_id: string | null }

const leesKop = async (sb: SupabaseClient, orgId: string, invoerId: string) =>
    eis<Kop | null>(await sb.from('voorraad_invoer').select('status, dossier_id, ketting_id').eq('organization_id', orgId).eq('id', invoerId).maybeSingle(), 'levering');

/** Null: deze levering is er niet (meer), of hoort niet bij het kantoor. */
async function leesStand(sb: SupabaseClient, orgId: string, invoerId: string): Promise<Stand | null> {
    let kop = await leesKop(sb, orgId, invoerId);
    for (;;) {
        if (!kop?.dossier_id || !['concept', 'geboekt'].includes(kop.status)) return null;
        const s = await leesAlles(sb, orgId, invoerId, kop, kop.dossier_id);
        const na = await leesKop(sb, orgId, invoerId);
        /* Net geboekt terwijl we lazen: dan kan de oude inkoopprijs al weg zijn. Lees het opnieuw, als geboekt. */
        if (na?.status === kop.status) return s;
        kop = na;
    }
}

/** Een nummer dat nergens bij hoort: zonder ketting is er geen gelezen factuur. */
const GEEN = '00000000-0000-0000-0000-000000000000';
interface Regelrij { volgorde: number; bron_naam: string; concept: Record<string, unknown> | null; winkel_product_id: string | null; ontvangen_aantal: unknown; bron_prijs_cents: number | null; omrekening: unknown; btw_pct: unknown; ean_gescand: boolean }

async function leesAlles(sb: SupabaseClient, orgId: string, invoerId: string, kop: Kop, dossierId: string): Promise<Stand> {
    const [rijen, keten, plekrijen, plaatsingen] = await Promise.all([
        sb.from('voorraad_invoer_regels').select('volgorde, bron_naam, concept, winkel_product_id, ontvangen_aantal, bron_prijs_cents, omrekening, btw_pct, ean_gescand')
            .eq('organization_id', orgId).eq('invoer_id', invoerId).eq('overslaan', false).order('volgorde').limit(1000),
        sb.from('kantoor_ketens').select('plan').eq('organization_id', orgId).eq('id', kop.ketting_id ?? GEEN).maybeSingle(),
        sb.from('opslag_locaties').select('id, code, naam, soort, parent_id').eq('organization_id', orgId).order('volgorde').order('naam').limit(1000),
        alles<{ product_id: string; locatie_id: string; product: { type: string; actief: boolean } }>((van, tot) => sb.from('winkel_plaatsingen').select('product_id, locatie_id, product:winkel_producten!inner(type, actief)')
            .eq('organization_id', orgId).eq('rol', 'verkoop').order('created_at').order('id').range(van, tot).returns<{ product_id: string; locatie_id: string; product: { type: string; actief: boolean } }[]>()),
    ]);
    const regelrijen = eis<Regelrij[]>(rijen, 'telling'), plan = eis<{ plan: { lezing?: Lezing; natelling?: Natelling } | null } | null>(keten, 'factuur')?.plan;
    const plekken = eis<{ id: string; code: string; naam: string; soort: string; parent_id: string | null }[]>(plekrijen, 'plekken');
    const staat = eis<typeof plaatsingen.data>(plaatsingen, 'plaatsingen');
    /* Dezelfde plekken als de database aanneemt: een afdeling, of iets dat direct in de winkel staat. */
    const winkel = plekken.find((p) => p.code === 'WINKEL')?.id;
    const afdelingen = plekken.filter((p) => p.soort === 'afdeling' || (winkel !== undefined && p.parent_id === winkel)).map(({ id, naam }) => ({ id, naam }));
    const ids = [...new Set(regelrijen.flatMap((r) => r.winkel_product_id ?? []))];
    const [producten, zelfdeVerpakking, fotorijen, namen, markt] = await Promise.all([
        leesProducten(sb, orgId, ids, new Map(staat.toReversed().map((p) => [p.product_id, p.locatie_id]))),
        leesVerpakkingAkkoord(sb, orgId, ids),
        per100<{ id: string; product: string; updated_at: string }>(ids, 'foto\'s', (deel) => sb.from('kantoor_concepten').select('id, product:inhoud->product->>id, updated_at')
            .eq('organization_id', orgId).eq('soort', 'foto').eq('status', 'goedgekeurd').in('inhoud->product->>id', deel).order('updated_at').limit(1000)),
        regelrijen.some((r) => r.concept?.nieuw === true) ? alles<{ id: string; naam: string }>((van, tot) => sb.from('winkel_producten').select('id, naam').eq('organization_id', orgId).order('id').range(van, tot)) : { data: [], error: null },
        leesMarkt(sb, orgId, regelrijen.filter((r) => r.concept?.nieuw === true).map((r) => r.bron_naam)),
    ]);
    const regels: Leverregel[] = regelrijen.map((r) => ({
        regel: r.volgorde, naam: r.bron_naam, concept: r.concept, product_id: r.winkel_product_id, geteld: getal(r.ontvangen_aantal), prijs_cents: r.bron_prijs_cents, factor: getal(r.omrekening),
        btw_pct: getal(r.btw_pct), barcode: r.ean_gescand, verpakking_akkoord: zelfdeVerpakking(r.bron_naam, r.winkel_product_id),
    }));
    return {
        dossierId, geboekt: kop.status === 'geboekt', invoer_id: invoerId, regels, producten, winkelnamen: eis<{ id: string; naam: string }[]>(namen, 'productnamen'), afdelingen, pleknamen: Object.fromEntries(afdelingen.map((a) => [a.id, a.naam])),
        factuur: plan?.lezing ? { regels: plan.lezing.regels, sluit: plan.natelling?.sluit === true } : null,
        markt, plekken: meestal(staat.filter((p) => p.product.actief && afdelingen.some((a) => a.id === p.locatie_id))), fotos: Object.fromEntries(fotorijen.map((f) => [f.product, f.id])),
    };
}

/** Per soort de plek waar de meeste staan. Even veel op twee plekken: dan weten we het niet. */
function meestal(staat: { locatie_id: string; product: { type: string } }[]): Record<string, string | null> {
    const tel = new Map<string, Map<string, number>>();
    for (const { locatie_id, product: { type } } of staat) { const m = tel.get(type) ?? new Map<string, number>(); tel.set(type, m.set(locatie_id, (m.get(locatie_id) ?? 0) + 1)); }
    return Object.fromEntries([...tel].map(([type, m]) => { const [a, b] = [...m].sort((x, y) => y[1] - x[1]); return [type, b && b[1] === a[1] ? null : a[0]]; }));
}

interface Productrij {
    id: string; naam: string; type: string; eenheid: string; prijs_per: unknown; inkoop_excl_cents: number | null; winkelprijs_incl_cents: number | null; btw_pct: number; statiegeld_cents: number | null;
    actief: boolean; alcohol: boolean; alcohol_pct: unknown; ean: string | null; foto: unknown; foto_url: string | null; pagina_status: string; slug: string | null;
}
interface Artikelrij { id: string; slug: string; naam: string; prijs_cents: number | null; btw_pct: number; actief: boolean; verkoop_per: string; toonbank_gebeurtenis_id: string | null; kanalen: string[]; website_slug: string | null }
interface Vakrij { artikel_id: string; standaard_product_id: string | null; hoeveelheid: unknown; eenheid: string; per: string; artikel: Artikelrij }

async function leesProducten(sb: SupabaseClient, orgId: string, ids: string[], plek: Map<string, string>): Promise<Winkelproduct[]> {
    const [producten, vakken] = await Promise.all([
        per100<Productrij>(ids, 'producten', (deel) => sb.from('winkel_producten').select('id, naam, type, eenheid, prijs_per, inkoop_excl_cents, winkelprijs_incl_cents, btw_pct, statiegeld_cents, actief, alcohol, alcohol_pct, ean, foto, foto_url, pagina_status, slug').eq('organization_id', orgId).in('id', deel)),
        per100<Vakrij>(ids, 'artikelen', (deel) => sb.from('winkel_artikel_slots').select('artikel_id, standaard_product_id, hoeveelheid, eenheid, per, artikel:winkel_artikelen!inner(id, slug, naam, prijs_cents, btw_pct, actief, verkoop_per, toonbank_gebeurtenis_id, kanalen, website_slug)')
            .eq('organization_id', orgId).eq('artikel.organization_id', orgId).in('standaard_product_id', deel).limit(1000)),
    ]);
    const slugs = producten.flatMap((p) => p.slug ?? []);
    const adres = (kolom: 'slug' | 'website_slug') => per100<{ adres: string }>(slugs, 'adressen', (deel) => sb.from('winkel_artikelen').select(`adres:${kolom}`).eq('organization_id', orgId).in(kolom, deel).limit(1000));
    const [alleVakken, opSlug, opSite] = await Promise.all([
        per100<{ artikel_id: string }>([...new Set(vakken.map((v) => v.artikel_id))], 'vakken', (deel) => sb.from('winkel_artikel_slots').select('artikel_id').in('artikel_id', deel).limit(1000)),
        adres('slug'), adres('website_slug'),
    ]);
    const bezet = new Set([...opSlug, ...opSite].map((a) => a.adres));
    /* Zelfde regel als kantoor_schap_eigen: per stuk, precies één vak met één stuk, niet van een event. */
    const eigen = vakken.filter((v) => Number(v.hoeveelheid) === 1 && v.eenheid === 'stuk' && v.per === 'stuk' && v.artikel.verkoop_per === 'stuk' && v.artikel.toonbank_gebeurtenis_id === null
        && !(v.artikel.kanalen.length === 1 && v.artikel.kanalen[0] === 'event') && alleVakken.filter((a) => a.artikel_id === v.artikel_id).length === 1);
    return producten.map((p) => ({
        id: p.id, naam: p.naam, type: p.type, eenheid: p.eenheid, prijs_per: Number(p.prijs_per), inkoop_cents: p.inkoop_excl_cents, prijs_cents: p.winkelprijs_incl_cents, btw_pct: p.btw_pct, statiegeld_cents: p.statiegeld_cents,
        actief: p.actief, alcohol: p.alcohol, alcohol_pct: getal(p.alcohol_pct), heeft_barcode: Boolean(p.ean), heeft_foto: Boolean(p.foto ?? p.foto_url), op_site: p.pagina_status === 'live',
        adres_bezet: p.slug !== null && bezet.has(p.slug), afdeling_id: plek.get(p.id) ?? null,
        artikelen: eigen.filter((v) => v.standaard_product_id === p.id).map(({ artikel: a }): EigenArtikel => ({ id: a.id, naam: a.naam, prijs_cents: a.prijs_cents, btw_pct: a.btw_pct, actief: a.actief, kassa: a.kanalen.includes('toonbank'), website: a.website_slug !== null || (p.pagina_status === 'live' && a.slug === p.slug) }))
            .sort((a, b) => (a.id < b.id ? -1 : 1)),
    }));
}

/* ---------- De rondes ---------- */

/** Wat kantoor_schap_zet echt gedaan heeft, per regel van de factuur. */
interface Zetregel { regel: number; product_id: string; na: { prijs_cents: number | null } }
interface Wachtregel { regel: number; mist: string[] }
interface Ronde { id: string; dossierId: string; nr: number; versie: number; status: Status; besluit: { id: string; versie: number; echtPeriode: string | null; voorstel: Schapvoorstel; waarschuwing: string | null } | null; gezet: Zetregel[]; bleef: Wachtregel[] }

const GEDAAN: Status[] = ['uitgevoerd', 'bevestigd'];
const HALF: Status[] = ['gereed', 'bezig', 'controle_nodig'];

/** Per ronde alleen de nieuwste versie, de laatste ronde achteraan. */
async function leesRondes(sb: SupabaseClient, orgId: string, dossierIds: string[]): Promise<Ronde[]> {
    const taken = await per100<{ id: string; dossier_id: string; object: string; versie: number; taakstatus: Status; bewijs: { uitgevoerd?: { regels?: Zetregel[]; overgeslagen?: Wachtregel[] } } | null }>(dossierIds, 'schaptaken', (deel) => sb.from('kantoor_opdrachten')
        .select('id, dossier_id, object, versie, taakstatus, bewijs').eq('organization_id', orgId).in('dossier_id', deel).eq('taak_id', 'SCHAP-01').order('versie').limit(1000));
    const nieuwste = [...new Map(taken.map((t) => [`${t.dossier_id} ${t.object}`, t])).values()];
    const keuzes = await per100<{ id: string; opdracht_id: string; versie: number; echt_periode: string | null; voorstel: Schapvoorstel; waarschuwing: string | null }>(nieuwste.map((t) => t.id), 'besluiten', (deel) => sb.from('kantoor_keuzes')
        .select('id, opdracht_id, versie, echt_periode, voorstel, waarschuwing').eq('organization_id', orgId).in('opdracht_id', deel).order('versie').limit(1000));
    return nieuwste.map((t) => {
        const k = keuzes.findLast((x) => x.opdracht_id === t.id);
        /* Op gewicht: die zag hij met de nieuwe inkoop erbij toen hij ja zei. Daar komt geen tweede vraag over. */
        const gezien = new Set(k?.voorstel.regels.filter((x) => x.per).map((x) => x.regel));
        return {
            id: t.id, dossierId: t.dossier_id, nr: Number(t.object.split('#')[1]), versie: t.versie, status: t.taakstatus, gezet: t.bewijs?.uitgevoerd?.regels ?? [], bleef: (t.bewijs?.uitgevoerd?.overgeslagen ?? []).filter((x) => !gezien.has(x.regel)),
            besluit: k ? { id: k.id, versie: k.versie, echtPeriode: k.echt_periode, voorstel: k.voorstel, waarschuwing: k.waarschuwing } : null,
        };
    }).sort((a, b) => a.nr - b.nr);
}

const alleen = (v: Schapvoorstel, regels: { regel: number }[]): Schapvoorstel => ({ ...v, regels: v.regels.filter((r) => regels.some((x) => x.regel === r.regel)) });
/** Het laatste voorstel over deze levering, zonder wat al op het schap staat. Eerder geteld en weggegooid telt niet. */
function laatsteVoorstel(s: Stand, rondes: Ronde[]): Schapvoorstel | null {
    const r = rondes.findLast((x) => x.besluit?.voorstel.invoer_id === s.invoer_id);
    return r?.besluit ? (GEDAAN.includes(r.status) ? alleen(r.besluit.voorstel, r.bleef) : r.besluit.voorstel) : null;
}

/**
 * Wat er nu gevraagd zou worden. Na het boeken gaat het alleen nog over de regels van het laatste voorstel, en de oude
 * inkoop komt daaruit: bij het product staat dan de nieuwe al.
 */
function maakVers(s: Stand, eerder: Schapvoorstel | null): Schapuitslag {
    const over = s.geboekt && eerder ? s.regels.filter((l) => eerder.regels.some((r) => r.regel === l.regel || (r.product_id !== null && r.product_id === l.product_id))) : s.regels;
    const u = maakSchapvoorstel({ ...s, regels: s.geboekt ? over.filter((l) => l.product_id) : over, vorig: s.geboekt ? eerder ?? { invoer_id: s.invoer_id, regels: [] } : null });
    return u.voorstel ? { ...u, voorstel: neemKeuzesOver(u.voorstel, eerder, s.pleknamen) } : u;
}

const alsVraag = (v: Schapvoorstel, erbij: string | null = null): Voorstel => {
    const { vraag, waarschuwing } = schapvraag(v);
    return { vraag, waarschuwing: samen(erbij, waarschuwing), voorstel: v as unknown as Record<string, unknown> };
};
const NA_JA = 'Er is iets veranderd nadat je ja zei. Kijk nog een keer.';
/** eerder: het voorstel waar hij zelf iets in koos. */
const kwijt = (v: Schapvoorstel, eerder: Schapvoorstel | null) => (keuzeKwijt(v, eerder) ? 'Bij een product is de naam, de soort of het alcoholpercentage veranderd. Kijk na wat je daar eerder zelf invulde: dat kan weg zijn.' : null);
const samen = (...x: (string | null)[]) => x.filter(Boolean).join(' ') || null;

/** Een halve ronde (de verbinding viel weg) maakt hij af. */
async function legNeer(sb: SupabaseClient, orgId: string, r: Pick<Ronde, 'id' | 'status'>, v: Schapvoorstel, erbij: string | null): Promise<void> {
    let nu = r.status;
    const vraag = alsVraag(v, erbij);
    if (nu === 'gereed') nu = await zetTaak(sb, orgId, r.id, 'gereed', 'bezig', 'rol');
    if (nu === 'bezig') await zetTaak(sb, orgId, r.id, 'bezig', 'controle_nodig', 'rol', { uitkomst: vraag.voorstel });
    await vraagBesluit(sb, orgId, r.id, { ...vraag, actie: 'schap', bestemming: 'kantoor_schap', urgentie: 'vandaag' });
}

async function nieuweRonde(sb: SupabaseClient, orgId: string, dossierId: string, nr: number, v: Schapvoorstel, erbij: string | null): Promise<void> {
    const { error } = await sb.rpc('kantoor_taken_maak', { p_org: orgId, p_dossier: dossierId, p_taken: [{ taak_id: 'SCHAP-01', team: 'T04', object: `schap#${nr}`, voorgangers: [] }] });
    if (error) throw new OpslagFout(`kantoor_taken_maak: ${error.message}`, error.code ?? null);
    const r = (await leesRondes(sb, orgId, [dossierId])).find((x) => x.nr === nr);
    if (!r) throw new Error(`schap: ronde ${nr} is niet gemaakt`);
    if (HALF.includes(r.status)) await legNeer(sb, orgId, r, v, erbij);
}

/** Iemand anders was net eerder met dezelfde taak (twee tikken, twee schermen). Dan lezen we opnieuw. */
const NET_EERDER = ['WV041', 'WV044', 'WV047'];
async function metGeduld<T>(doe: () => Promise<T>): Promise<T> {
    for (let poging = 1; ; poging++) {
        try { return await doe(); } catch (e) {
            if (poging >= 5 || !(e instanceof OpslagFout) || !NET_EERDER.includes(e.code ?? '')) throw e;
            await new Promise((r) => setTimeout(r, 60 * poging));
        }
    }
}

/* ---------- Voorleggen ---------- */

/**
 * Legt de vraag voor het schap klaar, of werkt hem bij. Geeft 1 als er nu een open vraag ligt, anders 0.
 * Zelfde inhoud: geen nieuwe versie. Anders geteld of gekoppeld na een ja: een nieuwe versie, het oude ja telt niet meer.
 * echt: uitpakStand is 'echt'. Een ja uit de tijd dat het kantoor alleen meekeek, wordt dan opnieuw gevraagd.
 */
export function legSchapVoor(sb: SupabaseClient, orgId: string, dossierId: string, invoerId: string, echt: boolean): Promise<number> {
    return metGeduld(async () => {
        const s = await leesStand(sb, orgId, invoerId);
        if (!s || s.dossierId !== dossierId) return 0;
        const rondes = await leesRondes(sb, orgId, [dossierId]), t = rondes.at(-1);
        const eerder = laatsteVoorstel(s, rondes), v = maakVers(s, eerder).voorstel, erbij = v && kwijt(v, eerder);
        const vervalt = (r: Ronde) => zetTaak(sb, orgId, r.id, r.status, 'verouderd', 'registerbeheerder');
        /* Bleef er een teruggestuurde ronde liggen waar al een nieuwe op volgde, dan ruimen we die op. */
        for (const r of rondes) if (r !== t && r.status === 'teruggestuurd') await vervalt(r);
        const opnieuw = async () => { await nieuweRonde(sb, orgId, dossierId, (t?.nr ?? 0) + 1, v!, erbij); return 1; };

        if (!t) return v ? opnieuw() : 0;
        const gelijk = v !== null && t.besluit !== null && zelfdeVoorstel(t.besluit.voorstel, v);
        if (HALF.includes(t.status)) { if (v) await legNeer(sb, orgId, t, v, erbij); else await vervalt(t); return v ? 1 : 0; }
        if (t.status === 'akkoord_nodig') {
            if (!v) await vervalt(t);
            else if (!gelijk) await wijzigBesluit(sb, orgId, t.id, alsVraag(v, erbij));
            return v ? 1 : 0;
        }
        if (t.status === 'goedgekeurd') {
            /* Al geboekt: het ja uitvoeren doet zetSchap, en de database kijkt zelf of er iets veranderd is. */
            if (s.geboekt || (gelijk && !(echt && !t.besluit!.echtPeriode))) return 0;
            if (!v) { await vervalt(t); return 0; }
            await wijzigBesluit(sb, orgId, t.id, alsVraag(v, gelijk ? null : samen(NA_JA, erbij)));
            return 1;
        }
        if (t.status === 'teruggestuurd') { if (v) await opnieuw(); await vervalt(t); return v ? 1 : 0; }
        if (!v) return 0;
        if (GEDAAN.includes(t.status)) return t.bleef.length && (t.gezet.length || !zelfdeVoorstel(eerder!, v)) ? opnieuw() : 0;
        /* Nee gezegd, of vervallen. Pas als er vóór het boeken iets anders geteld is, komt er een nieuwe vraag. */
        return !s.geboekt && !(t.status === 'afgewezen' && gelijk) && ['afgewezen', 'verouderd'].includes(t.status) ? opnieuw() : 0;
    });
}

/* ---------- Uitvoeren ---------- */

export type Zetuitslag =
    /** schaduw en niet_geboekt: er is niets gebeurd. */
    | { stand: 'schaduw' | 'niet_geboekt' }
    /** Er is niets gebeurd en het ja blijft liggen; waarom staat er in gewone taal bij. */
    | { stand: 'wacht'; waarom: string }
    | {
        stand: 'klaar';
        /** Zoveel producten zijn door deze aanroep op de kassa gezet. */
        gezet: number;
        /** Er is na het ja iets veranderd: het voorstel ligt opnieuw bij Besluiten. */
        veranderd: boolean;
        /** Zoveel vragen over het schap liggen er nu open: 0 of 1. */
        vragen: number;
    };

/** Voert elk ja op het schap uit, precies één keer, en alleen bij een echte levering die geboekt is. */
export async function zetSchap(sb: SupabaseClient, orgId: string, invoerId: string): Promise<Zetuitslag> {
    if (await uitpakStand(sb, orgId, invoerId) !== 'echt') return { stand: 'schaduw' };
    const kop = await leesKop(sb, orgId, invoerId);
    if (kop?.status !== 'geboekt' || !kop.dossier_id) return { stand: 'niet_geboekt' };
    const dossierId = kop.dossier_id;
    let gezet = 0, veranderd = false;
    for (let keer = 0; ; keer++) {
        const rondes = await leesRondes(sb, orgId, [dossierId]);
        if (!rondes.length) return { stand: 'klaar', gezet, veranderd, vragen: 0 };
        const t = rondes.find((r) => r.status === 'goedgekeurd');
        /* Ook na een storing vlak na het zetten: dan ligt de volgende ronde er nog niet. */
        if (!t) return { stand: 'klaar', gezet, veranderd, vragen: await legSchapVoor(sb, orgId, dossierId, invoerId, true) };
        if (keer > 9) throw new Error('schap: het ja blijft terugkomen');
        const { data, error } = await sb.rpc('kantoor_schap_zet', { p_org: orgId, p_opdracht: t.id });
        if (!error) { const r = data as { al_gedaan: boolean; regels: Zetregel[] }; if (!r.al_gedaan) gezet += r.regels.length; continue; }
        const code = error.code ?? '';
        if (code === 'WV050') return { stand: 'niet_geboekt' };
        if (code === 'WV020') return { stand: 'wacht', waarom: 'Er staat nog een vraag open bij de factuur. Die vind je bij Besluiten.' };
        /* Een nieuw ja op een oude echt-periode helpt niet; een ja dat gegeven is toen het kantoor meekeek wel. */
        if (code === 'WV026' && t.besluit?.echtPeriode) return { stand: 'schaduw' };
        if (code === 'WV046') continue;
        if (!['WV026', 'WV051', 'WV054'].includes(code)) throw new Error(`schap zetten: ${code} ${error.message}`);
        await vraagOpnieuw(sb, orgId, invoerId, t.id);
        veranderd = true;
    }
}

/** Altijd een nieuwe versie, ook met dezelfde inhoud: de database legt daarbij opnieuw vast hoe alles er nu bij staat. */
async function vraagOpnieuw(sb: SupabaseClient, orgId: string, invoerId: string, opdrachtId: string): Promise<void> {
    await metGeduld(async () => {
        const s = await leesStand(sb, orgId, invoerId);
        const rondes = s ? await leesRondes(sb, orgId, [s.dossierId]) : [], t = rondes.at(-1);
        /* Een ander was ons voor: dan ligt de nieuwe vraag er al. */
        if (!s || t?.id !== opdrachtId || t.status !== 'goedgekeurd') return;
        const eerder = laatsteVoorstel(s, rondes), v = maakVers(s, eerder).voorstel;
        if (v) await wijzigBesluit(sb, orgId, t.id, alsVraag(v, samen(NA_JA, kwijt(v, eerder))));
        else await zetTaak(sb, orgId, t.id, 'goedgekeurd', 'verouderd', 'registerbeheerder');
    });
}

/* ---------- Aanpassen op de kaart ---------- */

/** Een vak dat er niet bij staat verandert niet. Leeg (null) haalt zijn eigen keuze weg: dan geldt weer wat het kantoor voorstelt. */
export const wijzigingSchema = z.object({
    regel: z.number().int(),
    prijs_cents: z.number().int().min(1).max(9_999_999).nullish(),
    btw_pct: z.union([z.literal(9), z.literal(21)]).nullish(),
    statiegeld_cents: z.number().int().min(0).max(10_000).nullish(),
    afdeling_id: z.guid().nullish(),
    alcohol_pct: z.number().min(0).lt(100).nullish(),
}).strict();
export type Schapwijziging = z.infer<typeof wijzigingSchema>;

export type Wijziguitslag =
    /** Keur precies dit besluit in deze versie goed, tenzij veranderd waar is: laat hem dan eerst de nieuwe kaart zien. kaart null: er is niets meer te vragen. */
    | { ok: true; besluitId: string; versie: number; veranderd: boolean; kaart: Schapkaart }
    | { ok: true; besluitId: null; versie: null; veranderd: true; kaart: null }
    /** veranderd: hij keek naar een oude kaart. ongeldig: een waarde of plek die niet kan. */
    | { ok: false; reden: 'veranderd' | 'al_beslist' | 'ongeldig' };

/**
 * Legt zijn wijzigingen over een vers voorstel en bewaart dat als nieuwe versie. Een lege lijst is "kijk opnieuw".
 * Goedkeuren gebeurt hier niet; een eerder ja vervalt. veranderd: er is buiten zijn wijziging om ook iets anders geworden.
 */
export async function wijzigSchap(sb: SupabaseClient, orgId: string, w: { besluitId: string; versie: number; wijzigingen: Schapwijziging[] }): Promise<Wijziguitslag> {
    const lijst = z.array(wijzigingSchema).max(500).safeParse(w.wijzigingen);
    if (!lijst.success) return { ok: false, reden: 'ongeldig' };
    return metGeduld(async (): Promise<Wijziguitslag> => {
        const k = eis<{ voorstel: Schapvoorstel; taak: { dossier_id: string } } | null>(await sb.from('kantoor_keuzes').select('voorstel, taak:kantoor_opdrachten!opdracht_id!inner(dossier_id)').eq('organization_id', orgId).eq('id', w.besluitId).eq('actie', 'schap').maybeSingle(), 'besluit');
        const s = k ? await leesStand(sb, orgId, k.voorstel.invoer_id) : null;
        const rondes = k ? await leesRondes(sb, orgId, [k.taak.dossier_id]) : [], t = rondes.at(-1);
        if (!s || !t?.besluit || t.besluit.id !== w.besluitId || t.besluit.versie !== w.versie) return { ok: false, reden: 'veranderd' };
        const wacht = GEDAAN.includes(t.status) && t.bleef.length > 0;
        if (!wacht && !['akkoord_nodig', 'goedgekeurd'].includes(t.status)) return { ok: false, reden: 'al_beslist' };
        if (lijst.data.some((x) => x.afdeling_id && s.pleknamen[x.afdeling_id] === undefined)) return { ok: false, reden: 'ongeldig' };

        const eerder = laatsteVoorstel(s, rondes)!;
        const zagHij = maakVers(s, eerder).voorstel;
        if (!zagHij) {
            if (!wacht) await zetTaak(sb, orgId, t.id, t.status, 'verouderd', 'registerbeheerder');
            return { ok: true, besluitId: null, versie: null, veranderd: true, kaart: null };
        }
        /* Wat hij leegmaakt telt niet meer als zijn keuze; daarna komt erbij wat hij invulde. */
        const leeg = (regel: number) => lijst.data.filter((x) => x.regel === regel).flatMap((x) => Object.entries(x).filter(([, waarde]) => waarde === null).map(([vak]) => vak));
        const zonder = { ...eerder, regels: eerder.regels.map((r) => ({ ...r, zelf: Object.fromEntries(Object.entries(r.zelf ?? {}).filter(([vak]) => !leeg(r.regel).includes(vak))) as Wijziging })) };
        let v = maakVers(s, zonder).voorstel!;
        let weg = false;
        for (const { regel, ...vakken } of lijst.data) {
            /* Hangt er intussen iets anders aan deze regel, dan ging zijn wijziging daar niet over. */
            const r = v.regels.find((x) => x.regel === regel), zag = eerder.regels.find((x) => x.regel === regel);
            if (!r || !zag || !zelfdeProduct(zag, r)) { weg = true; continue; }
            v = wijzigRegel(v, regel, Object.fromEntries(Object.entries(vakken).filter(([, x]) => x !== null && x !== undefined)) as Wijziging);
        }
        const veranderd = weg || !zelfdeVoorstel(eerder, zagHij);
        const erbij = kwijt(v, eerder), kaart = schapkaart(v, s.pleknamen);
        const uit = (id: string, versie: number): Wijziguitslag => ({ ok: true, besluitId: id, versie, veranderd, kaart: { ...kaart, waarschuwing: samen(erbij, kaart.waarschuwing) } });
        const zelfde = zelfdeVoorstel(eerder, v);
        if (zelfde && t.status === 'akkoord_nodig') return uit(t.besluit.id, t.besluit.versie);
        if (wacht) await nieuweRonde(sb, orgId, s.dossierId, t.nr + 1, v, erbij);
        else await wijzigBesluit(sb, orgId, t.id, alsVraag(v, erbij));
        const nu = (await leesRondes(sb, orgId, [s.dossierId])).at(-1);
        if (!nu?.besluit || nu.status !== 'akkoord_nodig' || !zelfdeVoorstel(nu.besluit.voorstel, v)) return { ok: false, reden: 'veranderd' };
        return uit(nu.besluit.id, nu.besluit.versie);
    });
}

/**
 * Hij is klaar met deze kaart. Dat kan als er regels bleven liggen, en bij een ja dat het kantoor nooit uitvoert omdat het bij deze levering
 * alleen meekijkt. Er verandert niets aan de winkel; na het boeken komt de vraag niet terug.
 */
export async function sluitSchap(sb: SupabaseClient, orgId: string, w: { besluitId: string; versie: number }): Promise<{ ok: true } | { ok: false; reden: 'veranderd' | 'al_beslist' | 'loopt' }> {
    return metGeduld(async () => {
        const k = eis<{ voorstel: Schapvoorstel; taak: { dossier_id: string } } | null>(await sb.from('kantoor_keuzes').select('voorstel, taak:kantoor_opdrachten!opdracht_id!inner(dossier_id)').eq('organization_id', orgId).eq('id', w.besluitId).eq('actie', 'schap').maybeSingle(), 'besluit');
        const rondes = k ? await leesRondes(sb, orgId, [k.taak.dossier_id]) : [], t = rondes.at(-1);
        if (!k || !t?.besluit || t.besluit.id !== w.besluitId || t.besluit.versie !== w.versie) return { ok: false, reden: 'veranderd' };
        const dicht = (x: Ronde) => zetTaak(sb, orgId, x.id, x.status, 'verouderd', 'registerbeheerder');
        if (t.status === 'goedgekeurd') {
            /* Op echt voert het kantoor dit ja nog uit. */
            if (await uitpakStand(sb, orgId, k.voorstel.invoer_id) === 'echt') return { ok: false, reden: 'loopt' };
            await dicht(t);
            return { ok: true };
        }
        if (!GEDAAN.includes(t.status) || !t.bleef.length) return { ok: false, reden: 'al_beslist' };
        /* Wat uitgevoerd is blijft uitgevoerd. Er komt een ronde bij over wat bleef liggen, en die gaat meteen dicht. */
        const s = await leesStand(sb, orgId, k.voorstel.invoer_id), v = s && maakVers(s, laatsteVoorstel(s, rondes)).voorstel;
        if (!v) return { ok: true };
        await nieuweRonde(sb, orgId, t.dossierId, t.nr + 1, v, null);
        const nu = (await leesRondes(sb, orgId, [t.dossierId])).at(-1)!;
        if (nu.status === 'akkoord_nodig') await dicht(nu);
        return { ok: true };
    });
}

/* ---------- Lezen voor het scherm ---------- */

export interface Schaplevering {
    dossierId: string; invoerId: string;
    /** Wanneer er voor het laatst iets met deze vraag gebeurde. */
    op: string;
    /** vraag: wacht op zijn antwoord. goedgekeurd: hij zei ja, het zetten moet nog. wacht: na zijn ja bleven er regels liggen en er is geen nieuwe vraag. */
    stand: 'vraag' | 'goedgekeurd' | 'wacht';
    besluitId: string; versie: number;
    /** De ruwe waarden om te wijzigen, op hetzelfde regelnummer als in de kaart. */
    voorstel: Schapvoorstel;
    kaart: Schapkaart;
    /** Er kan minstens één product mee en het voorstel klopt nog. Nee: laat "Ja, zet klaar" weg. */
    kanJa: boolean;
    /** Er is iets anders geworden sinds dit voorstel. Haal met wijzigSchap (lege lijst) de verse kaart op. */
    veranderd: boolean;
    /** Over de factuur zelf: een korting, andere kosten. */
    meldingen: string[];
    /** Waarom de database een regel liet liggen, in gewone woorden. Alleen na een ja. */
    bleef: { regel: number; naam: string; waarom: string[] }[];
    /** Wat uit deze levering al op het schap staat. */
    gedaan: { regel: number; naam: string; product_id: string; prijs_cents: number | null }[];
    /** De plekken om uit te kiezen. */
    afdelingen: Afdeling[];
}

/** De kaarten "Naar het schap", één per levering. Leest alleen. invoerId: alleen die levering. */
export async function leesSchap(sb: SupabaseClient, orgId: string, invoerId: string | null = null, nu = new Date()): Promise<Schaplevering[]> {
    const taken = await alles<{ dossier_id: string; taakstatus: Status; bleef: Wachtregel[] | null; updated_at: string }>((van, tot) => sb.from('kantoor_opdrachten').select('dossier_id, taakstatus, bleef:bewijs->uitgevoerd->overgeslagen, updated_at')
        .eq('organization_id', orgId).eq('taak_id', 'SCHAP-01').in('taakstatus', ['akkoord_nodig', 'goedgekeurd', ...GEDAAN]).order('id').range(van, tot).returns<{ dossier_id: string; taakstatus: Status; bleef: Wachtregel[] | null; updated_at: string }[]>());
    /* Wat na een ja bleef liggen, blijft twee maanden in beeld. */
    const grens = new Date(nu.getTime() - 60 * 86_400_000).toISOString();
    const loopt = eis<typeof taken.data>(taken, 'schaptaken').filter((t) => !GEDAAN.includes(t.taakstatus) || (t.bleef?.length && t.updated_at >= grens));
    const rondes = await leesRondes(sb, orgId, [...new Set(loopt.map((t) => t.dossier_id))]);
    const lees = async (dossierId: string): Promise<Schaplevering | null> => {
        const eigen = rondes.filter((r) => r.dossierId === dossierId), t = eigen.at(-1)!;
        const wacht = GEDAAN.includes(t.status) && t.bleef.length > 0;
        if (!t.besluit || !(wacht || ['akkoord_nodig', 'goedgekeurd'].includes(t.status)) || (invoerId && t.besluit.voorstel.invoer_id !== invoerId)) return null;
        const s = await leesStand(sb, orgId, t.besluit.voorstel.invoer_id);
        if (!s) return null;
        const eerder = laatsteVoorstel(s, eigen)!, u = maakVers(s, eerder);
        /* Wat bleef liggen en nu vanzelf klopt, hoeft hij niet meer te zien. */
        if (wacht && !u.voorstel) return null;
        const basis = wacht ? u.voorstel! : eerder;
        const voorstel = { ...basis, regels: basis.regels.map((r) => ({ ...r, open: u.voorstel?.regels.find((x) => x.regel === r.regel)?.open ?? r.open })) };
        const kaart = schapkaart(voorstel, s.pleknamen), veranderd = !u.voorstel || !zelfdeVoorstel(eerder, u.voorstel);
        const naam = (r: Ronde, regel: number) => r.besluit?.voorstel.regels.find((x) => x.regel === regel)?.naam ?? `Regel ${regel}`;
        return {
            dossierId, invoerId: s.invoer_id, op: loopt.filter((x) => x.dossier_id === dossierId).map((x) => x.updated_at).sort().at(-1)!, stand: wacht ? 'wacht' : t.status === 'akkoord_nodig' ? 'vraag' : 'goedgekeurd', besluitId: t.besluit.id, versie: t.besluit.versie, voorstel,
            /* De bewaarde waarschuwing telt: daar staat ook in dat er na zijn ja iets veranderde. */
            kaart: wacht ? kaart : { ...kaart, waarschuwing: t.besluit.waarschuwing }, kanJa: t.status === 'akkoord_nodig' && !veranderd && kaart.regels.some((r) => r.gaat_mee), veranderd, meldingen: u.meldingen,
            bleef: wacht ? t.bleef.map((b) => ({ regel: b.regel, naam: naam(t, b.regel), waarom: b.mist.map(vaknaam) })) : [],
            gedaan: eigen.flatMap((r) => r.gezet.map((z) => ({ regel: z.regel, naam: naam(r, z.regel), product_id: z.product_id, prijs_cents: z.na.prijs_cents }))), afdelingen: s.afdelingen,
        };
    };
    /* Een paar tegelijk: elke levering is een handvol vragen aan de database. */
    const dossiers = [...new Set(rondes.map((r) => r.dossierId))], uit: Schaplevering[] = [];
    for (let i = 0; i < dossiers.length; i += 10) uit.push(...(await Promise.all(dossiers.slice(i, i + 10).map(lees))).filter((x): x is Schaplevering => x !== null));
    return uit;
}

/** Bij welke leveringen deze besluiten horen (een verschil of het schap), om ze na de tik te boeken en te zetten. */
export async function leveringenVan(sb: SupabaseClient, orgId: string, besluitIds: string[]): Promise<string[]> {
    const rijen = await per100<{ invoer: string | null }>([...new Set(besluitIds)], 'besluiten', (deel) => sb.from('kantoor_keuzes').select('invoer:voorstel->>invoer_id').eq('organization_id', orgId).in('id', deel).in('actie', ['schap', 'verschil_akkoord']));
    return [...new Set(rijen.flatMap((r) => r.invoer ?? []))];
}
