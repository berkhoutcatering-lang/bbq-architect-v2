/**
 * De knoppen van de week klaarzetten en van de kamer Bestellen. Er gaat hier
 * niets naar buiten: klussen verdelen, voorbereiding bij een opdracht zetten,
 * afvinken en besteldagen bewaren.
 *
 * Huisregels: Zod op alle invoer, opnieuw inloggen controleren binnen de
 * actie, en de organisatie komt nooit uit de browser.
 */
'use server';

import { z } from 'zod';
import type { SupabaseClient } from '@supabase/supabase-js';
import { toonbankLid } from '@/app/verkoop/toonbank/_lib/lid';
import { schrijfBesteltijd } from '@/lib/kantoor/bestellen/besteltijd';
import { laadKlusStappen, laadKlussen } from '@/lib/kantoor/week/laden';
import { allergieSleutel, dagenTussen, heleSleutel, klusVoorstellen, rondeSleutel, stapSleutel } from '@/lib/kantoor/week/week';
import { alles, type Antwoord } from '@/lib/alles';
import { bulkScheduleEventPrep, verwijderTaken, type BulkScheduleResult } from '@/lib/prep/bulkSchedule';
import { teVeel } from '@/lib/prep/vroegste';
import { amsterdamDag } from '@/lib/today/vandaagBlokken';

type ActionResult<T> = { data: T } | { error: string };

const Dag = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const Id = z.coerce.number().int().positive();
const NIET_INGELOGD = { error: 'Je bent niet ingelogd.' };
const MISLUKT = { error: 'Bewaren lukte niet. Probeer het nog eens.' };

function meld(waar: string, e: unknown) {
    console.error(`[week] ${waar}:`, e instanceof Error ? e.message : e);
    return MISLUKT;
}

/**
 * Keukenklussen op een dag zetten. `dag: null` = niet nodig; dan stelt het kantoor hem niet nog eens voor. Staan er stappen bij het gerecht, dan
 * wordt elke stap een eigen taak, op de dag die hij voor die stap koos. `gezet` = het aantal taken.
 */
export async function verdeelKlussen(input: unknown): Promise<ActionResult<{ gezet: number; overgeslagen: number }>> {
    const Klus = z.object({ sleutel: z.string().max(60), dag: Dag.nullable(), stappen: z.array(z.object({ nr: z.number().int().positive(), dag: Dag })).max(999).optional() });
    const parsed = z.object({ klussen: z.array(Klus).min(1).max(200) }).safeParse(input);
    if (!parsed.success) return { error: 'Deze klussen konden niet gelezen worden.' };
    const { supabase, orgId } = await toonbankLid();
    if (!orgId) return NIET_INGELOGD;
    try {
        const vandaag = amsterdamDag(new Date());
        const { orders, taken } = await laadKlussen(supabase, orgId, vandaag);
        /* Zijn de stappen niet te lezen, dan stopt het hier: liever niets dan één grote klus die hij niet zo gekozen heeft. */
        const stappen = await laadKlusStappen(supabase, orgId, orders);
        /* Opnieuw uitgerekend: wat al verdeeld is of geannuleerd werd, valt vanzelf weg. */
        const open = new Map(klusVoorstellen(orders, taken, vandaag, stappen).map((v) => [v.sleutel, v]));
        const rijen = parsed.data.klussen.flatMap(({ sleutel, dag, stappen: gekozen = [] }) => {
            const v = open.get(sleutel);
            if (!v) return [];
            /* Zonder event: de klus hoort bij de bestelling. In de agenda zou hij anders ná de ophaaldag
               komen te staan, want daar telt `dagen` vanaf het feest en hier terug vanaf het ophalen. */
            const rij = (batch_key: string, tekst: string, op: string | null, duration_min: number | null = null) => ({
                organization_id: orgId, batch_key, text: `${v.titel}: ${tekst}`, duration_min,
                dagen: op === null ? 0 : dagenTussen(op, v.ophaaldag), status: op === null ? 'skipped' : 'planned', phase: 'other', qty_source: 'manual',
            });
            if (dag === null) { open.delete(sleutel); return [rij(sleutel, v.wat, null)]; }
            const op = new Map(gekozen.map((x) => [x.nr, x.dag])), klein = v.stappen ?? [];
            /* Zijn de stappen intussen anders dan hij zag, dan eerst opnieuw laten kijken. */
            if (op.size !== klein.length || gekozen.length !== klein.length || klein.some((x) => !op.has(x.nr)) || [dag, ...op.values()].some((d) => !v.dagen.includes(d))) return [];
            open.delete(sleutel);
            return klein.length ? klein.map((x) => rij(stapSleutel(sleutel, x.nr), x.tekst, op.get(x.nr)!, x.minuten)) : [rij(sleutel, v.wat, dag)];
        });
        if (!rijen.length) return { error: 'Er is intussen iets veranderd. De lijst is ververst.' };
        const { data, error } = await supabase.from('prep_tasks').insert(rijen).select('id');
        if (error) return meld('klussen bewaren', error);
        const over = await eersteBlijft(supabase, orgId, new Set(rijen.map((r) => heleSleutel(r.batch_key))), new Set((data ?? []).map((r) => r.id as number)));
        if (!over.length) return { error: 'Dit is net ook op een andere plek verdeeld. Dat blijft staan; de lijst is ververst.' };
        const gezet = over.filter((r) => r.status !== 'skipped').length;
        return { data: { gezet, overgeslagen: over.length - gezet } };
    } catch (e) { return meld('klussen verdelen', e); }
}

type NetBewaard = { id: number; batch_key: string; status: string | null; created_at: string };
/**
 * Is dezelfde klus op twee plekken tegelijk verdeeld (of daar "niet nodig" genoemd), dan blijft per klus alleen staan wat het eerst bewaard is.
 * Geeft terug wat er van `mijn` rijen over is.
 */
async function eersteBlijft(sb: SupabaseClient, orgId: string, klussen: ReadonlySet<string>, mijn: ReadonlySet<number>): Promise<NetBewaard[]> {
    const { data, error } = await alles<NetBewaard>((a, b) => sb.from('prep_tasks').select('id, batch_key, status, created_at').eq('organization_id', orgId).like('batch_key', 'bestelling:%').order('id').range(a, b) as unknown as Antwoord<NetBewaard>);
    if (error) throw new Error(error.message);
    const rijen = data.filter((r) => klussen.has(heleSleutel(r.batch_key)));
    const weg = teVeel<number, NetBewaard>(rijen, (r) => heleSleutel(r.batch_key));
    const fout = await verwijderTaken(sb, orgId, weg);
    if (fout) throw new Error(fout.message);
    return rijen.filter((r) => mijn.has(r.id) && !weg.includes(r.id));
}

/* ── Opdrachten voorbereiden ───────────────────────────────────────────── */

/** Eén taak zoals hij bij de opdracht komt te staan. `minuten` null = tijd nog invullen. */
export interface VoorbereidTaak { tekst: string; dag: string; minuten: number | null }
const Gezien = z.array(z.object({ tekst: z.string().max(5_000), dag: Dag, minuten: z.number().int().nullable() })).min(1).max(1_000);
/** Alles wat hij op het scherm zag. Is er één ding anders, dan is het niet meer wat hij goedkeurde. */
const zoals = (l: readonly VoorbereidTaak[]) => l.map((t) => JSON.stringify([t.dag, t.minuten, t.tekst])).sort().join('\n');

const WAAROM: Record<NonNullable<BulkScheduleResult['reason']>, string> = {
    event_not_found: 'Deze opdracht bestaat niet meer.', no_org_match: 'Deze opdracht bestaat niet meer.',
    no_date: 'Bij deze opdracht staat nog geen datum.', no_guests: 'Bij deze opdracht staat nog niet voor hoeveel personen.',
    no_start_time: 'Bij deze opdracht staat nog geen begintijd. Vul die eerst in; vanaf daar rekent het kantoor terug wanneer elke taak moet beginnen.',
    no_dishes: 'Bij deze opdracht staat nog geen menu.', no_gerechten_match: 'De gerechten op dit menu staan niet in je gerechtenboek.',
    db_error: 'De stappen konden niet gelezen worden. Er is niets veranderd. Probeer het nog eens.',
};

/** `gezien`: de taken zoals hij ze zag. Is het menu, een recept of de begintijd intussen veranderd, dan komt er niets bij. */
async function plan(input: unknown, dryRun: boolean, gezien?: VoorbereidTaak[]): Promise<ActionResult<VoorbereidTaak[]>> {
    const parsed = z.object({ eventId: Id }).safeParse(input);
    if (!parsed.success) return { error: 'Deze opdracht kon niet gelezen worden.' };
    const { supabase, user, orgId } = await toonbankLid();
    if (!orgId) return NIET_INGELOGD;
    try {
        if (gezien) {
            const nu = await plan(input, true);
            if ('error' in nu) return nu;
            if (zoals(nu.data) !== zoals(gezien)) return { error: 'Er is intussen iets veranderd. Bekijk het voorstel opnieuw.' };
        }
        /* Nooit `force`: wat er al staat, blijft staan. */
        const uit = await bulkScheduleEventPrep(supabase, parsed.data.eventId, orgId, { dryRun, alleenBekendeTijden: true, userId: user?.id ?? null });
        if (uit.reason === 'db_error') console.error('[week] voorbereiding:', uit.error);
        if (uit.reason) return { error: WAAROM[uit.reason] };
        if (!uit.tasks.length) return { error: 'De voorbereiding van deze opdracht staat er al.' };
        return { data: uit.tasks.map((t) => ({ tekst: t.text, dag: amsterdamDag(new Date(t.scheduled_at)), minuten: t.duration_min || null })).sort((a, b) => a.dag.localeCompare(b.dag)) };
    } catch (e) { return meld('voorbereiding', e); }
}
/** Kijken welke taken er bij een opdracht zouden komen. Er wordt niets bewaard. */
export async function bekijkVoorbereiding(input: unknown): Promise<ActionResult<VoorbereidTaak[]>> { return plan(input, true); }
/** De taken bij de opdracht zetten; daar worden ze ook afgevinkt. */
export async function maakVoorbereiding(input: unknown): Promise<ActionResult<{ gezet: number }>> {
    const parsed = z.object({ gezien: Gezien }).safeParse(input);
    if (!parsed.success) return { error: 'Bekijk eerst het voorstel voor deze opdracht.' };
    const uit = await plan(input, false, parsed.data.gezien as VoorbereidTaak[]);
    return 'error' in uit ? uit : { data: { gezet: uit.data.length } };
}

/** Een verdeelde klus afvinken, of het vinkje weer weghalen. */
export async function zetKlusKlaar(input: unknown): Promise<ActionResult<{ klaar: boolean }>> {
    const parsed = z.object({ id: Id, klaar: z.boolean() }).safeParse(input);
    if (!parsed.success) return { error: 'Deze klus kon niet gelezen worden.' };
    const { supabase, orgId } = await toonbankLid();
    if (!orgId) return NIET_INGELOGD;
    const { id, klaar } = parsed.data;
    const { data, error } = await supabase.from('prep_tasks').update({ status: klaar ? 'done' : 'planned', completed_at: klaar ? new Date().toISOString() : null })
        .eq('id', id).eq('organization_id', orgId).like('batch_key', 'bestelling:%').select('id');
    if (error) return meld('klus afvinken', error);
    return data?.length ? { data: { klaar } } : { error: 'Deze klus bestaat niet meer.' };
}

/** Toch wel nodig: het kantoor stelt weer voor wat eerder "niet nodig" was. Alleen onze eigen overgeslagen regels verdwijnen. */
export async function stelOpnieuwVoor(): Promise<ActionResult<{ ok: true }>> {
    const { supabase, orgId } = await toonbankLid();
    if (!orgId) return NIET_INGELOGD;
    const { error } = await supabase.from('prep_tasks').delete().eq('organization_id', orgId).eq('status', 'skipped').like('batch_key', 'bestelling:%');
    return error ? meld('opnieuw voorstellen', error) : { data: { ok: true } };
}

/** Een taak die meteen af is: onthouden dat iets gedaan is, of dat terugdraaien. Twee keer drukken geeft één taak. */
async function onthoud(sb: SupabaseClient, orgId: string, batch_key: string, text: string, klaar = true): Promise<ActionResult<{ ok: true }>> {
    const { data, error } = await sb.from('prep_tasks').select('id').eq('organization_id', orgId).eq('batch_key', batch_key).limit(1);
    if (error) return meld('nakijken', error);
    const stand = { status: klaar ? 'done' : 'skipped', completed_at: klaar ? new Date().toISOString() : null };
    if (!data?.length && !klaar) return { data: { ok: true } };
    const { error: e } = data?.length ? await sb.from('prep_tasks').update(stand).eq('batch_key', batch_key).eq('organization_id', orgId)
        : await sb.from('prep_tasks').insert({ organization_id: orgId, batch_key, text, dagen: 0, phase: 'other', qty_source: 'manual', ...stand });
    return e ? meld('onthouden', e) : { data: { ok: true } };
}

/** De klant is gevraagd naar allergieën (gebeld of gemaild). Het antwoord vult Mathijs zelf in bij de bestelling. */
export async function markeerGevraagd(input: unknown): Promise<ActionResult<{ ok: true }>> {
    const parsed = z.object({ orderId: Id }).safeParse(input);
    if (!parsed.success) return { error: 'Deze bestelling kon niet gelezen worden.' };
    const { supabase, orgId } = await toonbankLid();
    if (!orgId) return NIET_INGELOGD;
    const { data: o, error } = await supabase.from('winkel_orders').select('id, nummer').eq('id', parsed.data.orderId).eq('organization_id', orgId).maybeSingle();
    if (error) return meld('bestelling zoeken', error);
    return o ? onthoud(supabase, orgId, allergieSleutel(o.id as number), `Allergieën gevraagd bij ${o.nummer}`) : { error: 'Deze bestelling bestaat niet meer.' };
}

/** Deze bestelronde is klaar: besteld, of dit keer niets nodig. `klaar: false` zet hem weer open. */
export async function rondeKlaar(input: unknown): Promise<ActionResult<{ ok: true }>> {
    const parsed = z.object({ leverancierId: Id, dag: Dag, klaar: z.boolean().default(true) }).safeParse(input);
    if (!parsed.success) return { error: 'Deze bestelronde kon niet gelezen worden.' };
    const { supabase, orgId } = await toonbankLid();
    if (!orgId) return NIET_INGELOGD;
    const { data: l, error } = await supabase.from('leveranciers').select('id, naam').eq('id', parsed.data.leverancierId).eq('organization_id', orgId).maybeSingle();
    if (error) return meld('leverancier zoeken', error);
    return l ? onthoud(supabase, orgId, rondeSleutel(l.id as number, parsed.data.dag), `Bestelronde ${l.naam} klaar`, parsed.data.klaar) : { error: 'Deze leverancier bestaat niet meer.' };
}

/** Op welke dagen en voor hoe laat er bij een leverancier besteld wordt. Geen dagen = leegmaken. */
export async function zetBesteltijd(input: unknown): Promise<ActionResult<{ ok: true }>> {
    const parsed = z.object({
        leverancierId: Id, dagen: z.array(z.number().int().min(1).max(7)).max(7),
        tijd: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Vul een tijd in als uu:mm').nullable(),
        levertijd: z.number().int().min(0, 'De levertijd kan niet onder nul').max(60, 'Vul hooguit 60 dagen in').nullable(),
    }).safeParse(input);
    if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Dit kon niet gelezen worden.' };
    const { supabase, orgId } = await toonbankLid();
    if (!orgId) return NIET_INGELOGD;
    const { leverancierId, dagen, tijd, levertijd } = parsed.data;
    const { data, error } = await supabase.from('leveranciers').update({ order_cutoff: schrijfBesteltijd({ dagen, tijd }), lead_time_days: levertijd })
        .eq('id', leverancierId).eq('organization_id', orgId).select('id');
    if (error) return meld('besteltijd bewaren', error);
    return data?.length ? { data: { ok: true } } : { error: 'Deze leverancier bestaat niet meer.' };
}
