/**
 * Van gelezen factuur naar telling, en van telling naar verschil.
 *
 * zetTellingKlaar maakt van een kloppende factuur een levering op het uitpakscherm.
 * legVerschillenVoor maakt van elk verschil één besluit voor Mathijs. Hier wordt
 * niets geboekt: de voorraad verandert niet.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { naamGelijkenis, verpakkingBotst } from '@/lib/voorraad/invoer';
import { verschilDelen } from '../ontvangst/aftik';
import { rekenOm } from './artikel';
import { leesDatum, prijsBasis, type Lezing, type Natelling } from './lees';
import { maakTaken, vraagBesluit, wijzigBesluit, zetTaak, type Voorstel } from './opslag';
import type { Status } from './register';
import { alIngevoerd, type Alvraag, type Ingevoerd, type ZelfBinnen } from './zelfingevoerd';

/**
 * Zei de eigenaar bij het koppelen dat het wel dezelfde verpakking is? Dat geldt voor deze naam op de factuur met dit product, ook bij een
 * volgende levering. Hangt die regel intussen aan een ander product, dan telt het niet meer.
 */
export async function leesVerpakkingAkkoord(sb: SupabaseClient, orgId: string, productIds: string[]): Promise<(naam: string, productId: string | null) => boolean> {
    const ja = new Set<string>();
    for (let i = 0; i < productIds.length; i += 100) {
        const { data, error } = await sb.from('voorraad_invoer_regels').select('bron_naam, winkel_product_id, concept').eq('organization_id', orgId).in('winkel_product_id', productIds.slice(i, i + 100)).not('concept->>verpakking_akkoord', 'is', null).limit(1000);
        if (error) throw new Error(`verpakkingen lezen: ${error.message}`);
        for (const r of (data ?? []) as { bron_naam: string; winkel_product_id: string; concept: { verpakking_akkoord?: string } | null }[]) if (r.concept?.verpakking_akkoord === r.winkel_product_id) ja.add(`${r.bron_naam}\n${r.winkel_product_id}`);
    }
    return (naam, productId) => ja.has(`${naam}\n${productId}`);
}

export interface Telregel { nr: number; naam: string; code: string | null; aantal: number | null; eenheid: string | null; inhoud: number | null; prijs_cents: number | null; btw_pct: number | null }

/** Retour, niet geleverd, of een korting (bedrag onder nul): er valt niets uit te pakken. De kaart op de besluitenlijst meldt het. */
export const nietGeleverd = (r: { aantal: number | null; bijkomend?: boolean; regeltotaalCents?: number | null }) => !r.bijkomend && ((r.aantal !== null && r.aantal <= 0) || (r.regeltotaalCents ?? 0) < 0);

/**
 * Bewijst de regel zichzelf? Aantal, prijs en regeltotaal staan alle drie op het papier en kloppen met elkaar.
 * Sluit de factuur niet, dan mag alleen zo'n regel zeggen hoeveel er hoort te zijn.
 */
const bewezenRegel = (r: Lezing['regels'][number]) => prijsBasis(r) !== null;

/**
 * De prijs van één eenheid zoals hij op de factuur staat: één doos als er dozen staan. Het boeken deelt hem door de doos.
 * Staat er een prijs per stuk op het papier, dan wordt dat hier de prijs van de hele doos.
 * Klopt de regel niet, dan is ook niet te zien waar de prijs bij hoort: leeg.
 */
function eenheidsprijs(r: Lezing['regels'][number]): number | null {
    const basis = prijsBasis(r);
    if (basis === null || !Number.isInteger(r.prijsCents)) return null;
    return basis === 'stuk' ? Math.round(r.prijsCents! * r.inhoud!) : r.prijsCents;
}

/** Alleen wat je kunt tellen. Een regel valt weg als de software zelf ziet dat het geen product is, nooit alleen omdat de AI dat zegt. */
export function telregels(l: Lezing, sluit = true): Telregel[] {
    return l.regels.filter((r) => !r.bijkomend && !nietGeleverd(r)).map((r) => {
        /* Rekent de regel per stuk in de doos, dan zitten er zoveel in, ook als er "fles" bij het aantal staat. */
        const om = rekenOm(1, prijsBasis(r) === 'stuk' ? null : r.eenheid, { koppeling: null, factuurInhoud: r.inhoud });
        return {
            nr: r.nr,
            /* Het factuurnummer erbij: anders zou een koppeling op "Regel 3" ook op een andere factuur slaan. */
            naam: r.omschrijving.trim() || `Regel ${r.nr} van factuur ${l.kop.factuurnummer ?? 'zonder nummer'} (naam niet gelezen)`,
            code: r.leverancierscode, aantal: sluit || bewezenRegel(r) ? r.aantal : null, eenheid: r.eenheid,
            inhoud: 'factor' in om ? om.factor : null, prijs_cents: eenheidsprijs(r), btw_pct: r.btwPct,
        };
    });
}

function eis<T>(r: { data: unknown; error: { message: string } | null }, wat: string): T {
    if (r.error) throw new Error(`${wat}: ${r.error.message}`);
    return r.data as T;
}

/**
 * Zet één gelezen factuur op het uitpakscherm. Nog eens aanroepen geeft dezelfde levering terug.
 * Sluit de factuur niet, dan gaat de levering toch door (besluit Mathijs 21-12: boeken hangt niet af van de factuur).
 * Aantallen die niet bewezen zijn blijven dan leeg: er wordt geteld, niet geraden.
 */
export async function zetTellingKlaar(sb: SupabaseClient, orgId: string, ketenId: string): Promise<{ invoerId: string; nieuw: boolean } | { reden: string } | { misschienDezelfde: Alvraag }> {
    const k = eis<{ plan: { dossier_id?: string; dubbel?: unknown; al_ingevoerd?: unknown; lezing?: Lezing; natelling?: Natelling } } | null>(
        await sb.from('kantoor_ketens').select('plan').eq('id', ketenId).eq('organization_id', orgId).eq('soort', 'levering').eq('bron_type', 'kantoor_post').maybeSingle(), 'ketting lezen');
    const { dossier_id: dossierId, lezing, natelling, dubbel, al_ingevoerd } = k?.plan ?? {};
    if (!dossierId || !lezing) return { reden: 'Deze factuur is nog niet gelezen.' };
    if (dubbel) return { reden: 'Deze factuur staat er al.' };
    if (al_ingevoerd) return { reden: 'Deze levering heb je zelf al ingevoerd.' };
    if (lezing.credit) return { reden: 'Een creditnota pak je niet uit.' };
    const regels = telregels(lezing, natelling?.sluit === true);
    if (!regels.length) return { reden: 'Van deze factuur is geen enkel product gelezen. Voer de levering zelf in bij Voorraad.' };
    const d = eis<{ status: string; leverancier_id: number | null; los_van?: string[] | null } | null>(await sb.from('kantoor_dossiers').select('status, leverancier_id, los_van').eq('id', dossierId).eq('organization_id', orgId).maybeSingle(), 'dossier lezen');
    if (d?.status !== 'open') return { reden: 'Beantwoord eerst de vraag bij deze factuur.' };
    const lev = eis<{ naam: string } | null>(await sb.from('leveranciers').select('naam').eq('id', d.leverancier_id).eq('organization_id', orgId).maybeSingle(), 'leverancier lezen');
    const m = await zoekIngevoerd(sb, orgId, dossierId, { leverancierId: d.leverancier_id, leverancier: lev?.naam ?? null, factuurnummer: lezing.kop.factuurnummer, datum: leesDatum(lezing.kop.datum) }, d.los_van ?? []);
    if (m) return { misschienDezelfde: m };
    await maakTaken(sb, orgId, dossierId);
    const { data, error } = await sb.rpc('kantoor_telling_klaarzetten', {
        p_org: orgId, p_dossier: dossierId, p_ketting: ketenId, p_leverancier_naam: lev?.naam ?? null, p_datum: leesDatum(lezing.kop.datum),
        p_totaal_cents: lezing.kop.totaalInclCents, p_regels: regels,
    });
    if (error) throw error;
    const r = data as { ok: boolean; invoer_id: string; nieuw: boolean };
    return r.ok ? { invoerId: r.invoer_id, nieuw: r.nieuw } : { reden: 'Deze factuur kan niet geteld worden.' };
}

/**
 * Ligt deze levering er al, zelf ingevoerd of als bestelling binnen geboekt zonder op de factuur te wachten? Dan zou hij twee keer in de voorraad komen.
 * losVan: waarvan Mathijs al zei dat het een andere levering is. Dat vraagt het kantoor niet nog eens.
 */
async function zoekIngevoerd(sb: SupabaseClient, orgId: string, dossierId: string, f: Parameters<typeof alIngevoerd>[0], losVan: string[]) {
    const al = eis<{ id: string } | null>(await sb.from('voorraad_invoer').select('id').eq('organization_id', orgId).eq('dossier_id', dossierId).neq('status', 'verworpen').limit(1).maybeSingle(), 'levering lezen');
    if (al) return null;
    const rijen = eis<Ingevoerd[]>(await sb.from('voorraad_invoer').select('id, status, leverancier_id, leverancier_naam, factuurnummer, datum, created_at, voorraad_invoer_regels(count)')
        .eq('organization_id', orgId).is('dossier_id', null).neq('status', 'verworpen').order('created_at', { ascending: false }).limit(500), 'eigen ontvangsten lezen');
    /* Zonder leverancier past een ontvangst bij elke factuur. Zei hij al bij welke hij hoort, dan niet nog eens vragen bij de rest. */
    const naamloos = rijen.filter((r) => r.leverancier_id === null && !r.leverancier_naam?.trim()).map((r) => r.id);
    const vergeven = new Set(naamloos.length ? eis<{ plan: { al_ingevoerd?: { invoer_id: string } } }[]>(await sb.from('kantoor_ketens').select('plan').eq('organization_id', orgId).eq('soort', 'levering')
        .in('plan->al_ingevoerd->>invoer_id', naamloos).neq('plan->>dossier_id', dossierId).limit(1000), 'eerdere antwoorden lezen').map((k) => k.plan.al_ingevoerd?.invoer_id) : []);
    /* Wat hij zelf binnen boekte en meetelt, weet de database: daar vraagt het boeken het ook. */
    const { leverancierId } = f;
    const zelf = leverancierId === null ? [] : eis<ZelfBinnen[] | null>(await sb.rpc('kantoor_zelf_binnen', { p_org: orgId, p_leverancier_id: leverancierId, p_dossier: dossierId }), 'eigen bestellingen lezen') ?? [];
    return alIngevoerd(f, rijen.filter((r) => !losVan.includes(r.id) && !vergeven.has(r.id)), zelf);
}

/**
 * Hooguit acht: eerst waar elk getypt woord in zit, dan wat het meest lijkt. Niets lijkt erop: een lege lijst.
 * factuur: de naam op het papier. Staat daar blik en is het product een fles, dan staat dat product onderaan.
 */
export function besteProducten<P extends { naam: string }>(tekst: string, producten: P[], factuur = tekst): P[] {
    const woorden = tekst.toLowerCase().split(/\s+/).filter(Boolean);
    return producten.map((p) => ({ p, score: naamGelijkenis(tekst, p.naam) + (woorden.every((w) => p.naam.toLowerCase().includes(w)) ? 1 : 0) }))
        .filter((x) => x.score > 0).sort((a, b) => Number(verpakkingBotst(factuur, a.p.naam) !== null) - Number(verpakkingBotst(factuur, b.p.naam) !== null) || b.score - a.score || a.p.naam.localeCompare(b.p.naam)).slice(0, 8).map((x) => x.p);
}

/* ---------- Verschillen ---------- */

export interface Getelderegel { regel: number; naam: string; /** Null: we weten niet hoeveel stuks het zijn. */ gefactureerd: number | null; ontvangen: number; kapot: number }

/** Dit kan niet goedgekeurd worden: de database weigert het bij een echte levering. */
const MEER = 'Er is meer geteld dan op de factuur staat. Het kantoor boekt nooit meer dan de factuur. Laat opnieuw tellen, alleen wat op de factuur staat, en vraag een factuur voor de rest.';

/** Null: alles is heel binnen, er valt niets te beslissen. */
export function verschilVraag(r: Getelderegel, invoerId: string): Voorstel | null {
    if (r.ontvangen === r.gefactureerd && r.kapot === 0) return null;
    return {
        vraag: `${r.naam}: ${r.gefactureerd === null ? '' : `${r.gefactureerd} op de factuur, `}${[`${r.ontvangen} heel binnen`, ...verschilDelen(r.gefactureerd, r.ontvangen, r.kapot)].join(', ')}. Klopt deze telling?`,
        waarschuwing: r.gefactureerd === null ? 'Hoeveel stuks er op de factuur staan is niet bekend. Vul dat in bij Uitpakken, bij deze regel. Dan rekent het kantoor het na.'
            : r.ontvangen > r.gefactureerd ? MEER : r.ontvangen + r.kapot > r.gefactureerd ? 'Er is meer binnen dan op de factuur staat.' : null,
        voorstel: { invoer_id: invoerId, regel: r.regel, geteld: r.ontvangen, gefactureerd: r.gefactureerd, kapot: r.kapot },
    };
}

interface Taak { id: string; object: string; taakstatus: Status; voorstel: Record<string, unknown> | null }
const DOOD: Status[] = ['verouderd', 'afgewezen', 'overgeslagen'];
const gelijk = (a: Record<string, unknown> | null, b: Record<string, unknown>) => a !== null && Object.keys(b).every((k) => a[k] === b[k]);

async function leesTaken(sb: SupabaseClient, orgId: string, dossierId: string): Promise<Taak[]> {
    const taken = eis<{ id: string; object: string; versie: number; taakstatus: Status }[]>(await sb.from('kantoor_opdrachten').select('id, object, versie, taakstatus')
        .eq('organization_id', orgId).eq('dossier_id', dossierId).eq('taak_id', 'VERSCHIL-01').order('versie', { ascending: true }).limit(1000), 'verschillen lezen');
    /* Per object telt alleen de nieuwste versie. */
    const nieuwste = [...new Map(taken.map((t) => [t.object, t])).values()];
    const keuzes = nieuwste.length ? eis<{ opdracht_id: string; voorstel: Record<string, unknown> }[]>(await sb.from('kantoor_keuzes').select('opdracht_id, voorstel').eq('organization_id', orgId).in('opdracht_id', nieuwste.map((t) => t.id)), 'besluiten lezen') : [];
    return nieuwste.map((t) => ({ ...t, voorstel: keuzes.find((k) => k.opdracht_id === t.id)?.voorstel ?? null }));
}

interface Plafond { regel: number; aantal: number; geboekt: number; akkoord_invoer_id: string | null; akkoord_aantal: number | null; akkoord_rest: number | null; akkoord_product: string | null }

/** De regels waar het akkoord op de levering nog past bij wat er nu geteld en gekoppeld is. Zelfde regel als de boekfunctie. */
async function geldigeAkkoorden(sb: SupabaseClient, orgId: string, dossierId: string, invoerId: string, regels: Getelderegel[]): Promise<Set<number>> {
    const [plafonds, rijen] = await Promise.all([
        sb.from('kantoor_plafonds').select('regel, aantal, geboekt, akkoord_invoer_id, akkoord_aantal, akkoord_rest, akkoord_product').eq('organization_id', orgId).eq('dossier_id', dossierId),
        sb.from('voorraad_invoer_regels').select('volgorde, winkel_product_id').eq('organization_id', orgId).eq('invoer_id', invoerId),
    ]);
    const product = new Map(eis<{ volgorde: number; winkel_product_id: string | null }[]>(rijen, 'telling lezen').map((r) => [Number(r.volgorde), r.winkel_product_id ?? null]));
    const geteld = new Map(regels.map((r) => [r.regel, r.ontvangen]));
    return new Set(eis<Plafond[]>(plafonds, 'akkoorden lezen').filter((p) => p.akkoord_invoer_id === invoerId && Number(p.akkoord_aantal) === geteld.get(p.regel)
        && Number(p.akkoord_rest) === Number(p.aantal) - Number(p.geboekt) && (p.akkoord_product ?? null) === (product.get(p.regel) ?? null)).map((p) => p.regel));
}

/**
 * Eén besluit per regel met een verschil. Opnieuw geteld: het oude voorstel vervalt, ook
 * een akkoord daarop. Geeft hoeveel vragen er nu open liggen. Gaat het bij één regel mis,
 * dan gaan de andere gewoon door en komt de fout er aan het eind uit.
 *
 * echt: het kantoor mag deze levering boeken. Dan komt er ook een nieuwe vraag als een akkoord
 * dat al op de levering stond niet meer past (anders geteld of anders gekoppeld), en als je na
 * een "nee" nog eens op Klaar tikt. Zonder vraag zou de levering voor altijd vastzitten.
 */
export async function legVerschillenVoor(sb: SupabaseClient, orgId: string, dossierId: string, invoerId: string, regels: Getelderegel[], echt = false): Promise<number> {
    const rondeVan = (t: Taak) => Number(t.object.split('#')[1]);
    let taken = await leesTaken(sb, orgId, dossierId);
    const laatste = (regel: number) => taken.filter((t) => t.object.startsWith(`regel:${regel}#`)).sort((a, b) => rondeVan(b) - rondeVan(a))[0];

    /* Teruggestuurd: een nieuwe ronde. Dezelfde taak mag maar een paar keer terug. */
    for (const t of regels.map((r) => laatste(r.regel))) {
        if (t?.taakstatus === 'teruggestuurd') t.taakstatus = await zetTaak(sb, orgId, t.id, 'teruggestuurd', 'verouderd', 'registerbeheerder');
    }

    const metVerschil = regels.map((r) => ({ r, v: verschilVraag(r, invoerId) }));
    const uitgevoerd = metVerschil.some(({ r, v }) => v && ['uitgevoerd', 'bevestigd'].includes(laatste(r.regel)?.taakstatus ?? ''));
    const geldig = echt && uitgevoerd ? await geldigeAkkoorden(sb, orgId, dossierId, invoerId, regels) : null;
    const nodig = metVerschil.flatMap(({ r, v }) => {
        const t = laatste(r.regel);
        /* Afgewezen met precies deze telling is beslist. Een vervallen taak begint opnieuw onder een nieuw nummer. */
        const opnieuw = !t || (DOOD.includes(t.taakstatus) && !(!echt && t.taakstatus === 'afgewezen' && v && gelijk(t.voorstel, v.voorstel)))
            || (geldig !== null && ['uitgevoerd', 'bevestigd'].includes(t.taakstatus) && !geldig.has(r.regel));
        return v && opnieuw ? [{ taak_id: 'VERSCHIL-01', team: 'T04', object: `regel:${r.regel}#${t ? rondeVan(t) + 1 : 1}`, voorgangers: [] }] : [];
    });
    if (nodig.length) {
        const { error } = await sb.rpc('kantoor_taken_maak', { p_org: orgId, p_dossier: dossierId, p_taken: nodig });
        if (error) throw error;
        taken = await leesTaken(sb, orgId, dossierId);
    }
    let n = 0;
    const fouten: unknown[] = [];
    for (const { r, v } of metVerschil) {
        try {
            if (await legEen(sb, orgId, laatste(r.regel), v, echt)) n++;
        } catch (e) { fouten.push(e); }
    }
    if (fouten.length) throw fouten[0];
    return n;
}

const GEDAAN: Status[] = ['uitgevoerd', 'uitvoering_onzeker', 'bevestigd'];

/** Waar: er ligt nu een open vraag. */
async function legEen(sb: SupabaseClient, orgId: string, t: Taak | undefined, v: Voorstel | null, echt: boolean): Promise<boolean> {
    if (!t) return false;
    if (!v) {
        if (!DOOD.includes(t.taakstatus) && !GEDAAN.includes(t.taakstatus)) await zetTaak(sb, orgId, t.id, t.taakstatus, 'verouderd', 'registerbeheerder');
        return false;
    }
    if (t.taakstatus === 'akkoord_nodig' || t.taakstatus === 'goedgekeurd') {
        /* Een ja uit de tijd dat het kantoor alleen meekeek, is nooit uitgevoerd. Voor een echte levering vraagt het kantoor het opnieuw. */
        if (gelijk(t.voorstel, v.voorstel) && !(echt && t.taakstatus === 'goedgekeurd')) return t.taakstatus === 'akkoord_nodig';
        await wijzigBesluit(sb, orgId, t.id, v);
        return true;
    }
    if (!['gereed', 'bezig', 'controle_nodig'].includes(t.taakstatus)) return false;
    let nu: Status = t.taakstatus;
    if (nu === 'gereed') nu = await zetTaak(sb, orgId, t.id, nu, 'bezig', 'rol');
    if (nu === 'bezig') await zetTaak(sb, orgId, t.id, 'bezig', 'controle_nodig', 'rol', { uitkomst: v.voorstel });
    await vraagBesluit(sb, orgId, t.id, { ...v, actie: 'verschil_akkoord', bestemming: 'kantoor_verschil_akkoord', urgentie: 'vandaag' });
    return true;
}

/**
 * Na opnieuw tellen of anders koppelen: een vraag of akkoord met een oud aantal blijft niet staan.
 * Niet meer geteld: de vraag vervalt, en komt terug na "Klaar met tellen". Wel geteld: hij krijgt het nieuwe aantal.
 */
export async function werkVragenBij(sb: SupabaseClient, orgId: string): Promise<void> {
    const taken = eis<{ id: string; taakstatus: Status }[]>(await sb.from('kantoor_opdrachten').select('id, taakstatus').eq('organization_id', orgId)
        .eq('taak_id', 'VERSCHIL-01').in('taakstatus', ['akkoord_nodig', 'goedgekeurd']).limit(200), 'verschillen lezen');
    if (!taken.length) return;
    const keuzes = eis<{ opdracht_id: string; voorstel: { invoer_id: string; regel: number } }[]>(await sb.from('kantoor_keuzes').select('opdracht_id, voorstel').eq('organization_id', orgId).in('opdracht_id', taken.map((t) => t.id)), 'besluiten lezen');
    const rijen = eis<{ invoer_id: string; volgorde: number; bron_naam: string; gefactureerd_aantal: number | null; ontvangen_aantal: number | null; geteld_kapot: number | null }[]>(
        await sb.from('voorraad_invoer_regels').select('invoer_id, volgorde, bron_naam, gefactureerd_aantal, ontvangen_aantal, geteld_kapot').eq('organization_id', orgId).in('invoer_id', [...new Set(keuzes.map((k) => k.voorstel.invoer_id))]), 'telling lezen');
    const fouten: unknown[] = [];
    for (const t of taken) {
        const k = keuzes.find((x) => x.opdracht_id === t.id);
        const r = rijen.find((x) => x.invoer_id === k?.voorstel.invoer_id && x.volgorde === k.voorstel.regel);
        if (!k || !r) continue;
        const v = r.ontvangen_aantal === null ? null : verschilVraag({
            regel: r.volgorde, naam: r.bron_naam, gefactureerd: r.gefactureerd_aantal === null ? null : Number(r.gefactureerd_aantal), ontvangen: Number(r.ontvangen_aantal), kapot: Number(r.geteld_kapot ?? 0),
        }, r.invoer_id);
        /* Of een oud ja nog telt, bekijkt "Klaar met tellen" (echt). Hier gaat het alleen om een aantal dat veranderde. */
        try { await legEen(sb, orgId, { ...t, object: '', voorstel: k.voorstel }, v, false); } catch (e) { fouten.push(e); }
    }
    if (fouten.length) throw fouten[0];
}

/** Een regel die Mathijs terugstuurde en die daarna niet meer geteld is, met zijn reden. */
export interface Hertelling { dossierId: string; regel: number; reden: string; /** Wanneer hij hem terugstuurde. */ op: string }

/** Welke regels opnieuw geteld moeten worden. Of dat al gebeurd is, ziet de aanroeper aan het moment van aftikken (nogTellen). */
export async function leesHertellingen(sb: SupabaseClient, orgId: string, dossierIds: string[]): Promise<Hertelling[]> {
    if (!dossierIds.length) return [];
    const taken = eis<{ id: string; dossier_id: string; object: string }[]>(await sb.from('kantoor_opdrachten').select('id, dossier_id, object').eq('organization_id', orgId)
        .eq('taak_id', 'VERSCHIL-01').eq('taakstatus', 'teruggestuurd').in('dossier_id', dossierIds).limit(500), 'teruggestuurd lezen');
    if (!taken.length) return [];
    const keuzes = eis<{ opdracht_id: string; reden: string | null; gekozen_at: string | null }[]>(await sb.from('kantoor_keuzes').select('opdracht_id, reden, gekozen_at').eq('organization_id', orgId)
        .in('opdracht_id', taken.map((t) => t.id)).order('gekozen_at', { ascending: false }), 'redenen lezen');
    return taken.flatMap((t) => {
        const k = keuzes.find((x) => x.opdracht_id === t.id && x.gekozen_at), regel = Number(/^regel:(\d+)#/.exec(t.object)?.[1]);
        return k && Number.isInteger(regel) ? [{ dossierId: t.dossier_id, regel, reden: k.reden ?? '', op: k.gekozen_at! }] : [];
    });
}

/** De reden als deze regel nog opnieuw geteld moet worden. Na het terugsturen nog eens geteld: dan is het gedaan. */
export const nogTellen = (h: Hertelling[], dossierId: string, r: { volgorde: number; afgetikt_at: string | null }): string | null =>
    h.find((x) => x.dossierId === dossierId && x.regel === Number(r.volgorde) && (!r.afgetikt_at || Date.parse(r.afgetikt_at) < Date.parse(x.op)))?.reden ?? null;
