/**
 * De knoppen van de week klaarzetten en van de kamer Bestellen. Er gaat hier
 * niets naar buiten: klussen verdelen, afvinken en besteldagen bewaren.
 *
 * Huisregels: Zod op alle invoer, opnieuw inloggen controleren binnen de
 * actie, en de organisatie komt nooit uit de browser.
 */
'use server';

import { z } from 'zod';
import type { SupabaseClient } from '@supabase/supabase-js';
import { toonbankLid } from '@/app/verkoop/toonbank/_lib/lid';
import { schrijfBesteltijd } from '@/lib/kantoor/bestellen/besteltijd';
import { laadKlussen } from '@/lib/kantoor/week/laden';
import { allergieSleutel, dagenTussen, klusVoorstellen, rondeSleutel } from '@/lib/kantoor/week/week';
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

/** Keukenklussen op een dag zetten. `dag: null` = niet nodig; dan stelt het kantoor hem niet nog eens voor. */
export async function verdeelKlussen(input: unknown): Promise<ActionResult<{ gezet: number; overgeslagen: number }>> {
    const parsed = z.object({ klussen: z.array(z.object({ sleutel: z.string().max(60), dag: Dag.nullable() })).min(1).max(200) }).safeParse(input);
    if (!parsed.success) return { error: 'Deze klussen konden niet gelezen worden.' };
    const { supabase, orgId } = await toonbankLid();
    if (!orgId) return NIET_INGELOGD;
    try {
        const vandaag = amsterdamDag(new Date());
        const { orders, taken } = await laadKlussen(supabase, orgId, vandaag);
        /* Opnieuw uitgerekend: wat al verdeeld is of geannuleerd werd, valt vanzelf weg. */
        const open = new Map(klusVoorstellen(orders, taken, vandaag).map((v) => [v.sleutel, v]));
        const rijen = parsed.data.klussen.flatMap(({ sleutel, dag }) => {
            const v = open.get(sleutel);
            if (!v || (dag !== null && !v.dagen.includes(dag))) return [];
            open.delete(sleutel);
            /* Zonder event: de klus hoort bij de bestelling. In de agenda zou hij anders ná de ophaaldag
               komen te staan, want daar telt `dagen` vanaf het feest en hier terug vanaf het ophalen. */
            return [{
                organization_id: orgId, batch_key: sleutel, text: `${v.titel}: ${v.wat}`,
                dagen: dag === null ? 0 : dagenTussen(dag, v.ophaaldag), status: dag === null ? 'skipped' : 'planned', phase: 'other', qty_source: 'manual',
            }];
        });
        if (!rijen.length) return { error: 'Er is intussen iets veranderd. De lijst is ververst.' };
        const { error } = await supabase.from('prep_tasks').insert(rijen);
        if (error) return meld('klussen bewaren', error);
        const gezet = rijen.filter((r) => r.status === 'planned').length;
        return { data: { gezet, overgeslagen: rijen.length - gezet } };
    } catch (e) { return meld('klussen verdelen', e); }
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
    const { error: e } = data?.length ? await sb.from('prep_tasks').update(stand).eq('id', data[0].id).eq('organization_id', orgId)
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
