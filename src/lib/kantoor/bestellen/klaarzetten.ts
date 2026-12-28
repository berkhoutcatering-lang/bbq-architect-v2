/**
 * Server-only: een bestelling klaarzetten, op besteld zetten en weer terug.
 *
 * Klaarzetten legt vast wat er nu op het blad staat (inkoop_order_lines en
 * items); de order blijft 'concept'. Hier wordt nooit iets verstuurd en de
 * voorraad verandert hier nooit. Alles loopt via het order-id en binnen de
 * eigen organisatie; de roeper controleert wie er is ingelogd.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { WINKEL_BESTELLING, buildBestelvoorstel, type BestelvoorstelItem } from '@/lib/dal/bestelvoorstel';
import { cancelConceptOrder, ensureConceptOrder, type OrderItemSnapshot, type OrderStatus } from '@/lib/dal/inkoopOrders';
import { langeDag } from '@/lib/kantoor/week/week';
import type { Uitslag } from '@/lib/mail/versturen';
import { amsterdamDag } from '@/lib/today/vandaagBlokken';
import { gekoppeldeLeveringen, hoeveelVan, leveringBij, leveringTeken, type LeveringRij, type Plek } from './blad';
import type { Herkomst } from './voorstel';

/** Een fout met een tekst die Mathijs mag lezen. */
export class BestelFout extends Error {}
/** Misschien is er al gemaild. Mag pas door als hij zegt dat het toch moet. */
export class MisschienGemaildFout extends BestelFout {}

/** Eén regel van de momentopname. `hoeveel` is wat er in de mail staat. */
export type KlaarItem = Omit<OrderItemSnapshot, 'btw_pct'> & { btw_pct: 9 | 21 | null; hoeveel: string; herkomst: Herkomst; nodig: number };
export interface KlaarBestelling { id: string; status: OrderStatus; leverancierId: number | null; naam: string; email: string | null; telefoon: string | null; plek: Plek; /** De gewone lijst, geen webshop-vakje. */ gewoon: boolean; op: string; /** Staat er een mail open die gestart is maar niet afgerond? */ mail: MailStand; items: KlaarItem[] }

export const plekVan = (vakje: string | null): Plek => (vakje === WINKEL_BESTELLING ? 'winkel' : 'keuken');
/** Alleen de gewone bestellingen; een webshop-vakje heeft zijn eigen bestelling op /inkoop. */
export const GEWONE_BESTELLING = `vakje.is.null,vakje.eq.${WINKEL_BESTELLING}`;

/* ── De mail van een bestelling ────────────────────────────────────────── */

/*
 * Vlak voor het mailen krijgt de bestelling een teken in de notitie. Daardoor
 * verandert ook zijn versie: een tweede tabblad met dezelfde mail komt er dan
 * niet meer langs. Er is geen eigen kolom voor. Breekt het versturen halverwege
 * af, of kwam er geen duidelijk antwoord terug, dan blijft het teken staan en
 * zegt het blad dat het niet zeker is.
 */
export type MailStand = 'bezig' | 'onzeker' | null;
const MAIL_TEKEN = 'mailen:';
/** Zonder tijd erbij: meteen onzeker, want er is al een (onduidelijk) antwoord. */
const MAIL_ONZEKER = `${MAIL_TEKEN}onzeker`;
/** Langer dan het versturen mag duren (maxDuration van /mailbox is 2 minuten). */
const MAIL_BEZIG_MS = 3 * 60_000;
const WORDT_GEMAILD = 'Deze bestelling wordt net gemaild. Kijk over een paar minuten of hij bij Onderweg staat.';

export function mailStand(notitie: string | null | undefined, nu = Date.now()): MailStand {
    if (!notitie?.startsWith(MAIL_TEKEN)) return null;
    return nu - Date.parse(notitie.slice(MAIL_TEKEN.length)) < MAIL_BEZIG_MS ? 'bezig' : 'onzeker';
}

/** Mag de mail van deze bestelling weg? Misschien al gemaild: alleen als hij dat weet en het toch wil. */
export function eisNietGemaild(stand: MailStand, toch = false): void {
    if (stand === 'bezig') throw new BestelFout(WORDT_GEMAILD);
    if (stand === 'onzeker' && !toch) throw new MisschienGemaildFout('Misschien is deze bestelling al gemaild. Kijk eerst bij Verzonden in je mail, of vraag het na bij de leverancier.');
}

const eis = (f: { message: string } | null, wat: string) => { if (f) throw new Error(`${wat}: ${f.message}`); };
/** Btw van een winkelproduct is bekend; bij een ingrediënt laten we het vak leeg. */
const btwBekend = (it: Pick<BestelvoorstelItem, 'btw_pct_vast'>): 9 | 21 | null => (it.btw_pct_vast === 9 || it.btw_pct_vast === 21 ? it.btw_pct_vast : null);

/** De duurzame orderregels: bron voor "onderweg" en voor de ontvangst. */
export function orderRegels(items: readonly BestelvoorstelItem[], orgId: string, orderId: string, btw: (it: BestelvoorstelItem) => 9 | 21 | null = btwBekend) {
    return items.map((it) => ({
        organization_id: orgId, concept_order_id: orderId, inventory_id: it.inventory_id, winkel_product_id: it.winkel_product_id ?? null,
        supplier_product_id: it.supplier_product_id ?? null, naam: it.naam, qty_needed: it.qty_needed, qty_ordered: it.qty_ordered, qty_received: null,
        unit: it.unit, unit_price_eur: it.unit_price_eur, btw_pct: btw(it), categorie: it.categorie ?? null,
    }));
}

const klaarItem = (it: BestelvoorstelItem): KlaarItem => ({
    inventory_id: it.inventory_id, winkel_product_id: it.winkel_product_id ?? null, naam: it.naam, qty: it.qty_ordered, unit: it.unit,
    unit_price_eur: it.unit_price_eur, line_total_eur: it.est_total_eur, btw_pct: btwBekend(it), categorie: it.categorie ?? null, events: it.events,
    hoeveel: hoeveelVan(it), herkomst: it.herkomst, nodig: it.qty_needed,
});

const sleutel = (r: { inventory_id?: unknown; winkel_product_id?: unknown; naam?: unknown }, aantal: unknown) => `${r.inventory_id ?? ''}|${r.winkel_product_id ?? ''}|${r.naam}|${Number(aantal)}`;
type Lijn = { inventory_id: number | null; winkel_product_id: string | null; naam: string; qty_ordered: unknown };

/**
 * Horen de regels en de momentopname bij elkaar? Brak het klaarzetten halverwege
 * af, dan niet; zo'n bestelling telt als "niet klaar" en gaat nooit de deur uit.
 */
export function isCompleet(items: unknown, lijnen: readonly Lijn[]): items is KlaarItem[] {
    if (!Array.isArray(items) || !items.length || items.length !== lijnen.length || !items.every((i) => typeof i?.hoeveel === 'string')) return false;
    const a = (items as KlaarItem[]).map((i) => sleutel(i, i.qty)).sort(), b = lijnen.map((l) => sleutel(l, l.qty_ordered)).sort();
    return a.every((x, n) => x === b[n]);
}

/** Leg de regels vast bij een concept. De order zelf eerst: zo wint er één als er twee keer tegelijk gedrukt wordt. */
export async function legVast(sb: SupabaseClient, orgId: string, orderId: string, items: readonly BestelvoorstelItem[], btw?: (it: BestelvoorstelItem) => 9 | 21 | null): Promise<void> {
    const { data: nu, error: leesFout } = await sb.from('concept_inkoop_orders').select('updated_at, send_note').eq('id', orderId).eq('organization_id', orgId).eq('status', 'concept').maybeSingle();
    eis(leesFout, 'bestelling lezen');
    if (!nu) throw new BestelFout('Deze bestelling is al besteld of weggehaald.');
    if (mailStand(nu.send_note as string | null) === 'bezig') throw new BestelFout(WORDT_GEMAILD);
    const bedrag = Math.round(items.reduce((s, it) => s + (it.price_unknown ? 0 : it.est_total_eur), 0) * 100) / 100;
    const { data: mijn, error } = await sb.from('concept_inkoop_orders')
        /* Een teken van een mail die niet afgerond is, blijft staan: ook na opnieuw klaarzetten kan hij al besteld zijn.
           Mist er een prijs, dan is het totaal niet bekend; het subtotaal is dan alleen wat we wel weten. */
        .update({ items: items.map(klaarItem), subtotal_eur: bedrag, total_eur: items.some((it) => it.price_unknown) ? null : bedrag })
        .eq('id', orderId).eq('organization_id', orgId).eq('status', 'concept').eq('updated_at', nu.updated_at as string).select('id');
    eis(error, 'bestelling bewaren');
    if (!mijn?.length) throw new BestelFout('Deze bestelling is net ergens anders veranderd. Kijk hem nog eens na.');
    const { error: weg } = await sb.from('inkoop_order_lines').delete().eq('concept_order_id', orderId).eq('organization_id', orgId);
    eis(weg, 'oude regels weghalen');
    const { error: erbij } = await sb.from('inkoop_order_lines').insert(orderRegels(items, orgId, orderId, btw));
    eis(erbij, 'regels bewaren');
}

const ORDER = 'id, status, leverancier_id, vakje, items, created_at, updated_at, sent_at, send_note, inkoop_order_lines(inventory_id, winkel_product_id, naam, qty_ordered, qty_received)';
interface OrderRij { id: string; status: OrderStatus; leverancier_id: number | null; vakje: string | null; items: unknown; created_at: string; updated_at: string; sent_at: string | null; send_note: string | null; inkoop_order_lines: (Lijn & { qty_received: unknown })[] }

async function leesOrder(sb: SupabaseClient, orgId: string, id: string): Promise<OrderRij | null> {
    const { data, error } = await sb.from('concept_inkoop_orders').select(ORDER).eq('id', id).eq('organization_id', orgId).maybeSingle();
    eis(error, 'bestelling lezen');
    return (data as unknown as OrderRij | null) ?? null;
}

/** Een klaargezette (of al bestelde) bestelling met de gegevens van de leverancier. Null = er staat niets klaar. */
export async function leesKlaar(sb: SupabaseClient, orgId: string, id: string): Promise<KlaarBestelling | null> {
    const o = await leesOrder(sb, orgId, id);
    if (!o || !isCompleet(o.items, o.inkoop_order_lines)) return null;
    const { data: l, error } = o.leverancier_id === null ? { data: null, error: null } : await sb.from('leveranciers').select('naam, email, tel').eq('id', o.leverancier_id).eq('organization_id', orgId).maybeSingle();
    eis(error, 'leverancier lezen');
    return {
        id: o.id, status: o.status, leverancierId: o.leverancier_id, naam: (l?.naam as string | undefined) ?? 'Onbekende leverancier',
        email: (l?.email as string | null | undefined)?.trim() || null, telefoon: (l?.tel as string | null | undefined)?.trim() || null, plek: plekVan(o.vakje), gewoon: o.vakje === null || o.vakje === WINKEL_BESTELLING,
        op: o.updated_at, mail: mailStand(o.send_note), items: o.items,
    };
}

/** Concepten met regels bij deze leverancier en plek, de nieuwste eerst. Een gewoon concept van /inkoop heeft geen regels. */
async function klareConcepten(sb: SupabaseClient, orgId: string, leverancierId: number, plek: Plek): Promise<string[]> {
    const v = sb.from('concept_inkoop_orders').select('id, inkoop_order_lines!inner(id)').eq('organization_id', orgId).eq('leverancier_id', leverancierId).eq('status', 'concept');
    const { data, error } = await (plek === 'winkel' ? v.eq('vakje', WINKEL_BESTELLING) : v.is('vakje', null)).order('updated_at', { ascending: false });
    eis(error, 'klaargezette bestellingen lezen');
    return ((data ?? []) as { id: string }[]).map((r) => r.id);
}

/** Zet het voorstel van nu klaar. Er gaat niets weg; hij staat daarna op het blad en in de mailbox om na te lezen. */
export async function zetKlaar(sb: SupabaseClient, orgId: string, leverancierId: number, plek: Plek): Promise<{ id: string; regels: number }> {
    const { data: l, error } = await sb.from('leveranciers').select('id').eq('id', leverancierId).eq('organization_id', orgId).is('archived_at', null).maybeSingle();
    eis(error, 'leverancier zoeken');
    if (!l) throw new BestelFout('Deze leverancier bestaat niet meer.');
    const s = await buildBestelvoorstel(sb, orgId, 14, { persistConcepts: false, plek });
    if (plek === 'winkel' ? s.winkel_leesfout : s.keuken_leesfout) throw new BestelFout('Niet alles was te lezen, dus de aantallen kloppen misschien niet. Er is niets klaargezet. Probeer het zo nog eens.');
    const items = s.per_leverancier.find((b) => b.leverancier_id === leverancierId)?.items ?? [];
    if (!items.length) throw new BestelFout(s.keuken_zonder_aantal?.some((z) => z.leverancier_id === leverancierId)
        ? 'Hier is geen aantal voor te berekenen: er is nog nooit geteld hoeveel er ligt. Er is niets klaargezet.' : 'Hier is nu niets meer voor nodig. Er is niets klaargezet.');
    /* Stond er al een klaar, dan die bijwerken: ook als hij van een andere dag is. */
    const [id = await ensureConceptOrder(sb, orgId, leverancierId, s.window.start, s.window.end, plek === 'winkel' ? { sleutel: WINKEL_BESTELLING, label: 'Winkel' } : null)] = await klareConcepten(sb, orgId, leverancierId, plek);
    await legVast(sb, orgId, id, items);
    return { id, regels: items.length };
}

/** Niet meer klaar: de regels gaan weg, het gewone concept van /inkoop blijft (met je eigen wijzigingen). */
export async function haalKlaarWeg(sb: SupabaseClient, orgId: string, id: string): Promise<void> {
    const o = await leesOrder(sb, orgId, id);
    if (!o || o.status !== 'concept') throw new BestelFout('Deze bestelling staat niet meer klaar.');
    if (mailStand(o.send_note) === 'bezig') throw new BestelFout(WORDT_GEMAILD);
    const { data, error } = await sb.from('concept_inkoop_orders').update({ items: [], send_note: null, subtotal_eur: null, total_eur: null })
        .eq('id', id).eq('organization_id', orgId).eq('status', 'concept').eq('updated_at', o.updated_at).or(GEWONE_BESTELLING).select('id');
    eis(error, 'bestelling leegmaken');
    if (!data?.length) throw new BestelFout('Deze bestelling staat niet meer klaar.');
    const { error: weg } = await sb.from('inkoop_order_lines').delete().eq('concept_order_id', id).eq('organization_id', orgId);
    eis(weg, 'regels weghalen');
}

/** Wat je zelf op de lijst zette, is besteld. Zette je er intussen een ander aantal op, dan blijft dat staan. */
export async function wisHandmatig(sb: SupabaseClient, orgId: string, regels: readonly { winkel_product_id?: string | null; nodig: number }[]): Promise<void> {
    const nodig = new Map(regels.flatMap((r) => (r.winkel_product_id ? [[r.winkel_product_id, r.nodig] as const] : [])));
    if (!nodig.size) return;
    const { data, error } = await sb.from('winkel_producten').select('id, bestel_handmatig').eq('organization_id', orgId).not('bestel_handmatig', 'is', null).in('id', [...nodig.keys()]);
    const ids = ((data ?? []) as { id: string; bestel_handmatig: unknown }[]).filter((p) => Number(p.bestel_handmatig) === Number(nodig.get(p.id))).map((p) => p.id);
    const { error: mis } = ids.length && !error ? await sb.from('winkel_producten').update({ bestel_handmatig: null }).eq('organization_id', orgId).in('id', ids) : { error };
    if (mis) console.warn('[bestellen] zelf op de lijst gezet wissen:', mis.message);
}

/** Is er langs een andere weg besteld, dan is wat er nog klaarstond bij deze leverancier van vóór die bestelling. */
export async function ruimKlaarOp(sb: SupabaseClient, orgId: string, leverancierId: number | null, plek: Plek, behalve: string): Promise<void> {
    if (leverancierId === null) return;
    for (const id of await klareConcepten(sb, orgId, leverancierId, plek)) {
        /* Net gemaild of net weg: die laten we staan, de bestelling zelf is al vastgelegd. */
        if (id !== behalve) await haalKlaarWeg(sb, orgId, id).catch((e: unknown) => { if (!(e instanceof BestelFout)) throw e; });
    }
}

/** Een aantal dat je zelf invulde bij een ingrediënt, geldt voor deze bestelling en niet voor de volgende. */
export async function wisEigenAantallen(sb: SupabaseClient, orgId: string, regels: readonly { inventory_id: number | null }[]): Promise<void> {
    const ids = regels.flatMap((r) => (r.inventory_id === null ? [] : [r.inventory_id]));
    if (!ids.length) return;
    const { data, error } = await sb.from('order_overrides').select('id, concept_inkoop_orders!inner(status, vakje)').eq('organization_id', orgId).in('inventory_id', ids)
        .not('override_qty', 'is', null).eq('concept_inkoop_orders.status', 'concept').is('concept_inkoop_orders.vakje', null);
    const { error: mis } = data?.length && !error ? await sb.from('order_overrides').update({ override_qty: null }).eq('organization_id', orgId).in('id', data.map((r) => r.id as string)) : { error };
    if (mis) console.warn('[bestellen] eigen aantallen wissen:', mis.message);
}

/** De bestelling zoals jij hem zag, en nog niet weg. Anders een fout in gewone woorden. */
async function eisKlaar(sb: SupabaseClient, orgId: string, id: string, versie: string | undefined): Promise<KlaarBestelling> {
    const k = await leesKlaar(sb, orgId, id);
    if (k && k.status !== 'concept') throw new BestelFout(k.status === 'sent' ? 'Deze bestelling staat al onderweg.' : 'Deze bestelling is al afgehandeld.');
    if (!k) throw new BestelFout('Deze bestelling staat niet meer klaar. Zet hem opnieuw klaar.');
    if (versie && versie !== k.op) throw new BestelFout(k.mail === 'bezig' ? WORDT_GEMAILD : k.mail === 'onzeker' ? 'Deze bestelling is intussen veranderd en misschien al gemaild. Kijk hem na in de kamer Bestellen.' : 'Deze bestelling is intussen opnieuw klaargezet. Kijk de aantallen nog eens na.');
    return k;
}

/**
 * De bestelling is de deur uit: gemaild of zelf besteld. Precies de regels die
 * klaarstonden, er wordt niets opnieuw gerekend. Vanaf nu is hij onderweg.
 * `versie` = de `op` die je zag toen je hem nakeek.
 */
export async function zetBesteld(sb: SupabaseClient, orgId: string, id: string, naar: string | null, versie?: string): Promise<KlaarBestelling> {
    const k = await eisKlaar(sb, orgId, id, versie);
    /* Zelf op besteld drukken terwijl de mail net weggaat, is twee keer hetzelfde. */
    if (naar === null && k.mail === 'bezig') throw new BestelFout(WORDT_GEMAILD);
    const { data, error } = await sb.from('concept_inkoop_orders')
        .update({ status: 'sent', sent_at: new Date().toISOString(), sent_to_email: naar, send_note: naar ? 'Zelf gemaild vanuit de mailbox' : 'Zelf besteld (geen mail verstuurd)' })
        .eq('id', id).eq('organization_id', orgId).eq('status', 'concept').eq('updated_at', k.op).select('id');
    eis(error, 'op besteld zetten');
    if (!data?.length) throw new BestelFout('Deze bestelling is net ergens anders veranderd. Kijk hem nog eens na.');
    await wisHandmatig(sb, orgId, k.items);
    if (k.gewoon) await wisEigenAantallen(sb, orgId, k.items);
    return k;
}

/**
 * Staat er bij dezelfde leverancier en plek nog een bestelling, bijvoorbeeld van
 * gisteren, waarvan de mail net weggaat of misschien al weg is? Dan zou de
 * leverancier hetzelfde twee keer krijgen.
 */
async function eisGeenAndereMail(sb: SupabaseClient, orgId: string, id: string, o: { leverancier_id: number | null; vakje: string | null }, toch: boolean): Promise<void> {
    if (o.leverancier_id === null) return;
    const v = sb.from('concept_inkoop_orders').select('id, send_note, inkoop_order_lines(id)').eq('organization_id', orgId).eq('leverancier_id', o.leverancier_id)
        .eq('status', 'concept').neq('id', id).like('send_note', `${MAIL_TEKEN}%`);
    const { data, error } = await (o.vakje === null ? v.is('vakje', null) : v.eq('vakje', o.vakje));
    eis(error, 'andere bestellingen lezen');
    const anders = (data ?? []) as { id: string; send_note: string; inkoop_order_lines: unknown[] }[];
    if (anders.some((a) => mailStand(a.send_note) === 'bezig')) throw new BestelFout('Er wordt net een andere bestelling naar deze leverancier gemaild. Kijk over een paar minuten bij Onderweg en kijk daarna de aantallen nog eens na.');
    if (anders.length && !toch) throw new MisschienGemaildFout('Een eerdere bestelling bij deze leverancier is misschien al gemaild. Kijk eerst bij Verzonden in je mail, of vraag het na bij de leverancier.');
    /* Hij weet het nu. Een oude zonder regels staat nergens meer in beeld; anders blijven we dit elke keer vragen. */
    const uitBeeld = anders.filter((a) => !a.inkoop_order_lines.length).map((a) => a.id);
    if (uitBeeld.length) eis((await sb.from('concept_inkoop_orders').update({ send_note: null }).eq('organization_id', orgId).eq('status', 'concept').in('id', uitBeeld)).error, 'oude bestelling bijwerken');
}

/** Zet het teken dat de mail nu weggaat, in één stap: alleen wie de laatste versie heeft, komt erlangs. Geeft de nieuwe versie. */
export async function claimMail(sb: SupabaseClient, orgId: string, id: string, versie: string, toch = false): Promise<string> {
    /* Eerst kijken zonder iets te veranderen: na de waarschuwing moet "toch versturen" met dezelfde versie kunnen. */
    const { data: o, error: leesFout } = await sb.from('concept_inkoop_orders').select('leverancier_id, vakje').eq('id', id).eq('organization_id', orgId).maybeSingle();
    eis(leesFout, 'bestelling lezen');
    const kijk = async () => { if (o) await eisGeenAndereMail(sb, orgId, id, o as { leverancier_id: number | null; vakje: string | null }, toch); };
    await kijk();
    const { data, error } = await sb.from('concept_inkoop_orders').update({ send_note: `${MAIL_TEKEN}${new Date().toISOString()}` })
        .eq('id', id).eq('organization_id', orgId).eq('status', 'concept').eq('updated_at', versie).select('updated_at');
    eis(error, 'bestelling vasthouden voor de mail');
    if (!data?.length) throw new BestelFout('Deze bestelling is net ergens anders veranderd. Kijk hem nog eens na.');
    const mijn = data[0].updated_at as string;
    /* En nog eens nu hij vaststaat: beginnen er twee tegelijk, dan ziet minstens één de ander. */
    try { await kijk(); } catch (e) { await stopMail(sb, orgId, id, mijn); throw e; }
    return mijn;
}

/** Mag deze bestelling nu gemaild worden? Vlak voor het versturen, op de server. */
export async function beginMail(sb: SupabaseClient, orgId: string, id: string, versie: string, toch = false): Promise<string> {
    const k = await eisKlaar(sb, orgId, id, versie);
    eisNietGemaild(k.mail, toch);
    return claimMail(sb, orgId, id, k.op, toch);
}

/**
 * De mail ging niet weg, of was geen bestelling: hij staat weer gewoon klaar. Geeft de nieuwe versie.
 * `misschienWeg` = er kwam geen duidelijk antwoord; dan blijft op de kaart staan dat het niet zeker is.
 */
export async function stopMail(sb: SupabaseClient, orgId: string, id: string, versie: string, misschienWeg = false): Promise<string> {
    const { data, error } = await sb.from('concept_inkoop_orders').update({ send_note: misschienWeg ? MAIL_ONZEKER : null })
        .eq('id', id).eq('organization_id', orgId).eq('status', 'concept').eq('updated_at', versie).select('updated_at');
    if (error) console.error('[bestellen] mail loslaten:', error.message);
    return (data?.[0]?.updated_at as string | undefined) ?? versie;
}

/** Wat er na het mailen met de bestelling gebeurde. */
export type NaMail = 'onderweg' | 'ander_adres' | 'niet_vastgelegd';

/** De mail is weg. Ging hij naar de leverancier, dan is er besteld; een proef naar een ander adres is geen bestelling. */
export async function naMail(sb: SupabaseClient, orgId: string, id: string, versie: string, aan: string): Promise<NaMail> {
    const naar = aan.trim().toLowerCase();
    try {
        const k = await leesKlaar(sb, orgId, id);
        if (k?.email && k.email.toLowerCase() !== naar) { await stopMail(sb, orgId, id, versie); return 'ander_adres'; }
        await zetBesteld(sb, orgId, id, naar, versie);
        return 'onderweg';
    } catch (e) {
        /* Het teken blijft staan: het blad zegt dan dat het niet zeker is. */
        console.error('[bestellen] mail is weg, vastleggen mislukt:', e instanceof Error ? e.message : e);
        return 'niet_vastgelegd';
    }
}

export type MailUitslag = Uitslag & { bestelling?: NaMail; /** De versie van nu, om het nog eens te proberen. */ versie?: string };

/** Een bestelling mailen: eerst kijken of hij nog zo klaarstaat, dan pas versturen, dan vastleggen. */
export async function mailBestelling(sb: SupabaseClient, orgId: string, b: { id: string; versie: string; /** Hij weet dat deze misschien al weg is. */ toch?: boolean }, aan: string, verstuur: () => Promise<Uitslag>): Promise<MailUitslag> {
    let versie: string;
    try { versie = await beginMail(sb, orgId, b.id, b.versie, b.toch); } catch (e) {
        if (e instanceof BestelFout) return { ok: false, fout: `${e.message} Er is nu geen mail verstuurd.`, ...(e instanceof MisschienGemaildFout ? { misschienWeg: true } : {}) };
        throw e;
    }
    const uit = await verstuur();
    if (uit.ok === false) return { ...uit, versie: await stopMail(sb, orgId, b.id, versie, uit.misschienWeg) };
    return { ok: true, bestelling: await naMail(sb, orgId, b.id, versie, aan) };
}

/** Toch niet besteld: van onderweg af. Kan alleen zolang er niets van binnen is. */
export async function zetTochNiet(sb: SupabaseClient, orgId: string, id: string): Promise<void> {
    const o = await leesOrder(sb, orgId, id);
    if (!o || o.status !== 'sent') throw new BestelFout('Deze bestelling staat niet meer onderweg.');
    if (o.inkoop_order_lines.some((l) => Number(l.qty_received ?? 0) > 0)) throw new BestelFout('Hier is al iets van binnen geboekt. Dan kan hij niet meer terug.');
    const { data: invoer, error } = await sb.from('voorraad_invoer').select('id').eq('organization_id', orgId).eq('inkoop_order_id', id).in('status', ['concept', 'geboekt']).limit(1);
    eis(error, 'ontvangst nakijken');
    if (invoer?.length) throw new BestelFout('Er staat al een ontvangst voor deze bestelling open. Gooi die eerst weg.');
    if (!(await cancelConceptOrder(sb, orgId, id, 'sent'))) throw new BestelFout('Deze bestelling staat niet meer onderweg.');
    /* Wat je zelf op de lijst had gezet, komt terug op de lijst. */
    for (const i of (Array.isArray(o.items) ? o.items : []) as KlaarItem[]) {
        if (i.herkomst !== 'zelf' || !i.winkel_product_id) continue;
        const { error: mis } = await sb.from('winkel_producten').update({ bestel_handmatig: i.nodig }).eq('id', i.winkel_product_id).eq('organization_id', orgId).is('bestel_handmatig', null);
        if (mis) console.warn('[bestellen] terug op de lijst zetten:', mis.message);
    }
}

async function zetNotitie(sb: SupabaseClient, orgId: string, o: OrderRij, velden: { status?: 'received' }, erbij: string | null): Promise<void> {
    const { data, error } = await sb.from('concept_inkoop_orders').update({ ...velden, ...(erbij ? { send_note: [o.send_note, erbij].filter(Boolean).join('\n') } : {}) })
        .eq('id', o.id).eq('organization_id', orgId).eq('status', 'sent').select('id');
    eis(error, 'bestelling bijwerken');
    if (!data?.length) throw new BestelFout('Deze bestelling staat niet meer onderweg.');
}

/** Deze bestelling is binnen en al verwerkt. Alleen de stand van de bestelling; de voorraad verandert niet. */
export async function zetBinnen(sb: SupabaseClient, orgId: string, id: string): Promise<void> {
    const o = await leesOrder(sb, orgId, id);
    if (!o || o.status !== 'sent') throw new BestelFout('Deze bestelling staat niet meer onderweg.');
    await zetNotitie(sb, orgId, o, { status: 'received' }, null);
}

export const winkelproducten = (regels: readonly { winkel_product_id: string | null }[]) => regels.flatMap((r) => (r.winkel_product_id ? [r.winkel_product_id] : []));

/** Leveringen die het kantoor boekte, en welke al bij een bestelling horen. */
/** Zo lang kan iets wat het kantoor boekte nog dezelfde doos zijn als wat hij zelf boekt. */
const LOS_MS = 14 * 86_400_000;
export async function laadLeveringen(sb: SupabaseClient, orgId: string): Promise<{ leveringen: LeveringRij[]; gekoppeld: Map<string, string> }> {
    const [l, g] = await Promise.all([
        sb.from('voorraad_invoer').select('id, leverancier_id, geboekt_at, voorraad_invoer_regels(winkel_product_id)').eq('organization_id', orgId).eq('status', 'geboekt').not('dossier_id', 'is', null).order('geboekt_at', { ascending: false }).limit(500),
        sb.from('concept_inkoop_orders').select('send_note, sent_at, vakje').eq('organization_id', orgId).eq('status', 'received').like('send_note', '%kantoorlevering:%').order('updated_at', { ascending: false }).limit(1_000),
    ]);
    eis(l.error, 'leveringen lezen');
    eis(g.error, 'leveringen bij bestellingen lezen');
    return {
        leveringen: ((l.data ?? []) as (LeveringRij & { voorraad_invoer_regels: { winkel_product_id: string | null }[] })[]).map(({ voorraad_invoer_regels: r, ...x }) => ({ ...x, producten: winkelproducten(r ?? []), net: Date.now() - Date.parse(x.geboekt_at!) < LOS_MS })),
        gekoppeld: gekoppeldeLeveringen(((g.data ?? []) as { send_note: string | null; sent_at: string | null; vakje: string | null }[]).map((r) => ({ notitie: r.send_note, sent_at: r.sent_at, plek: plekVan(r.vakje) }))),
    };
}

const alsVerstuurd = (o: OrderRij) => ({ leverancier_id: o.leverancier_id, sent_at: o.sent_at, notitie: o.send_note, gemaakt: o.created_at, producten: winkelproducten(o.inkoop_order_lines) });
/** Ruimer dan het uur waarin de database zelf naar een nieuwe levering kijkt (kantoor_zelf_slot). */
const NET_GEBOEKT_MS = 2 * 3_600_000;

/**
 * Boekte het kantoor sinds deze bestelling een levering van dezelfde leverancier, dan moet eerst
 * duidelijk zijn of dat deze bestelling was. Anders komt dezelfde doos twee keer bij de voorraad.
 * Voor elke knop die een bestelling bij de voorraad boekt: Ontvangst boeken bij Inkoop en het scherm Ontvangst.
 * Geeft de leveringen van net die hier nagekeken zijn. Komt er voor het boeken nog een bij, dan weigert de database.
 */
export async function eisLeveringBeantwoord(sb: SupabaseClient, orgId: string, id: string): Promise<string[]> {
    const [o, { leveringen, gekoppeld }] = await Promise.all([leesOrder(sb, orgId, id), laadLeveringen(sb, orgId)]);
    if (!o) return [];
    if (o.status === 'received') throw new BestelFout('Deze bestelling is al binnen. Er is nu niets bij je voorraad gekomen.');
    const l = leveringBij(alsVerstuurd(o), leveringen, gekoppeld);
    if (l) throw new BestelFout(`Op ${langeDag(amsterdamDag(new Date(l.geboekt_at!))).toLowerCase()} is er een levering ${l.anders ? 'met dezelfde producten' : 'van deze leverancier'} geteld en geboekt. Zeg eerst ${plekVan(o.vakje) === 'winkel' ? 'op de Bestellijst van de winkel' : 'op Inkoop'}, bij de bestelling die onderweg is, of ${l.samen ? 'deze in dezelfde levering zat' : 'dat deze was'}. Er is nu niets bij je voorraad gekomen.`);
    return leveringen.filter((x) => Date.now() - Date.parse(x.geboekt_at!) < NET_GEBOEKT_MS).map((x) => x.id);
}

/** "Is dat deze bestelling?" Ja = de bestelling is binnen; de voorraad is al bijgewerkt bij het tellen. Nee = niet nog eens vragen. */
export async function zetLevering(sb: SupabaseClient, orgId: string, id: string, leveringId: string, ja: boolean): Promise<void> {
    const [o, { leveringen, gekoppeld }] = await Promise.all([leesOrder(sb, orgId, id), laadLeveringen(sb, orgId)]);
    if (!o || o.status !== 'sent') throw new BestelFout('Deze bestelling staat niet meer onderweg.');
    if (!leveringBij(alsVerstuurd(o), leveringen.filter((l) => l.id === leveringId), gekoppeld)) throw new BestelFout('Deze levering past niet meer bij deze bestelling. Kijk het nog eens na.');
    await zetNotitie(sb, orgId, o, ja ? { status: 'received' } : {}, leveringTeken(leveringId, ja));
}
