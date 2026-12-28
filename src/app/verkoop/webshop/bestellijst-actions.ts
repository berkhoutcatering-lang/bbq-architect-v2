/**
 * De knoppen op de bestellijst vooraan: klaarzetten en een ontbrekende
 * ophaaltijd invullen. Meegeven loopt via zetOpgehaald (actions.ts).
 *
 * Huisregels: Zod op alle invoer, re-auth binnen de action, de organisatie
 * komt nooit uit de browser.
 */
'use server';

import { z } from 'zod';
import { revalidatePath } from 'next/cache';
import { toonbankLid } from '@/app/verkoop/toonbank/_lib/lid';
import { createServiceSupabase } from '@/lib/supabase-server';
import { klusFilter } from '@/lib/kantoor/week/week';
import { eisAllergieControle, nakijkTekst } from '@/lib/bestellingen/allergieslot';
import { zetOphaaltijdVan } from '@/lib/bestellingen/ophaaltijd';
import { evalueerWinkelMeldingen } from '@/lib/voorraad/meldingen';
import { verversNaAfloop } from '@/lib/website/verversSignaal';
import { maakSupabaseStore } from '@/lib/winkel/supabaseStore';
import { voorraadFout } from '@/lib/winkel/voorraad';

type ActionResult<T> = { data: T } | { error: string; nakijken?: string[] };

const PAD = '/verkoop/webshop';
const OrderId = z.coerce.number().int().positive();
const Dag = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

/**
 * Alles van een bestelling voor één dag klaarzetten, of terugzetten. Per regel
 * dezelfde databasefunctie als "ingepakt" in de webshop: klaarzetten boekt
 * gekoppelde producten van de voorraad af, terugzetten boekt ze terug. Lukt een
 * regel niet, dan blijft wat al klaarstond staan en zegt de melding hoeveel.
 */
export async function zetBestellingKlaar(input: unknown): Promise<ActionResult<{ klaar: number; totaal: number }>> {
    const parsed = z.object({ orderId: OrderId, dag: Dag, klaar: z.boolean(), nagekeken: z.boolean().default(false) }).safeParse(input);
    if (!parsed.success) return { error: 'Deze bestelling kon niet gelezen worden.' };
    const { supabase, user, orgId } = await toonbankLid();
    if (!user || !orgId) return { error: 'Je bent niet ingelogd.' };
    const { orderId, dag, klaar } = parsed.data;
    /* Het allergieslot staat op de server, dus een oude pagina komt er hier niet langs. Het geldt nog niet overal: apart zetten,
       ophalen, een doos scannen en de kassa zetten ook klaar en vragen niets. */
    if (klaar) {
        const slot = await eisAllergieControle(supabase, { orgId, orderId, dag, userId: user.id, naam: user.email ?? user.id, nagekeken: parsed.data.nagekeken });
        if (slot.ok === false) return slot.reden === 'nakijken' ? { error: nakijkTekst(slot.punten), nakijken: slot.punten } : { error: slot.melding };
    }

    const { data, error } = await supabase.from('winkel_order_regels').select('id, klaargezet_at, opgehaald_at')
        .eq('organization_id', orgId).eq('order_id', orderId).eq('klaar_op', dag).order('id');
    if (error) return { error: error.message };
    const regels = data ?? [];
    if (regels.length === 0) return { error: 'Op deze dag staat er niets van deze bestelling.' };

    const teDoen = regels.filter((r) => !r.opgehaald_at && Boolean(r.klaargezet_at) !== klaar);
    const producten = new Set<string>();
    let gedaan = 0;
    let fout: string | null = null;
    for (const r of teDoen) {
        const { data: uit, error: e } = await supabase.rpc('winkel_zet_klaargezet', { p_org: orgId, p_regel_id: r.id, p_klaargezet: klaar });
        if (e) { fout = voorraadFout(e.code, e.message, e.details); break; }
        gedaan += 1;
        for (const b of (uit as { boekingen?: { product_id: string }[] } | null)?.boekingen ?? []) producten.add(b.product_id);
    }
    if (producten.size) {
        await evalueerWinkelMeldingen(orgId, [...producten]);
        verversNaAfloop();
        revalidatePath('/voorraad/winkel');
    }
    if (gedaan) revalidatePath(PAD);
    const alKlaar = regels.filter((r) => r.klaargezet_at || r.opgehaald_at).length;
    const nuKlaar = klaar ? alKlaar + gedaan : alKlaar - gedaan;
    /* Staat alles klaar, dan is de keukenklus van deze bestelling ook klaar, met al zijn kleine taken. Bijzaak: mislukt dit, dan blijft alleen het vinkje staan. */
    if (gedaan && !fout) {
        /* De taak krijgt precies het moment van klaarzetten. Bij terugzetten gaan alleen die weer open; wat hij zelf al had afgevinkt blijft klaar. */
        const momenten = (rijen: { klaargezet_at: string | null }[] | null) => (rijen ?? []).flatMap((r) => (r.klaargezet_at ? [r.klaargezet_at as string] : [])).sort();
        const klussen = () => supabase.from('prep_tasks').update(klaar ? { status: 'done', completed_at: moment } : { status: 'planned', completed_at: null })
            .eq('organization_id', orgId).or(klusFilter(orderId, dag)).eq('status', klaar ? 'planned' : 'done');
        const na = klaar ? await supabase.from('winkel_order_regels').select('klaargezet_at').eq('organization_id', orgId).eq('order_id', orderId).eq('klaar_op', dag) : null;
        const moment = momenten(na?.data ?? null).at(-1) ?? new Date().toISOString();
        const { error: klusFout } = klaar ? await klussen() : await klussen().in('completed_at', momenten(regels));
        if (klusFout ?? na?.error) console.warn('[bestellijst] keukenklus bijwerken mislukt:', (klusFout ?? na?.error)!.message);
    }
    if (fout) return { error: regels.length > 1 ? `${fout} Er staan nu ${nuKlaar} van de ${regels.length} klaar.` : fout };
    return { data: { klaar: nuKlaar, totaal: regels.length } };
}

/** De ophaaltijd invullen, wijzigen of weghalen (tijd null). Alleen bij een bestelling op maat. */
export async function zetOphaaltijd(input: unknown): Promise<ActionResult<{ letOp: string | null }>> {
    const parsed = z.object({
        orderId: OrderId, dag: Dag,
        tijd: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Vul een tijd in als uu:mm').nullable(),
    }).safeParse(input);
    if (!parsed.success) return { error: 'Vul een tijd in, bijvoorbeeld 16:00.' };
    const { supabase, user, orgId } = await toonbankLid();
    if (!user || !orgId) return { error: 'Je bent niet ingelogd.' };
    const { data: org } = await supabase.from('organizations').select('slug').eq('id', orgId).maybeSingle();
    const store = maakSupabaseStore();
    const tenant = org?.slug ? await store.laadTenant(org.slug) : null;
    if (!tenant) return { error: 'De webshop heeft nog geen instellingen.' };
    try {
        const uit = await zetOphaaltijdVan(createServiceSupabase(), store, tenant, { orderId: parsed.data.orderId, dag: parsed.data.dag, tijd: parsed.data.tijd ?? null });
        if (uit.ok === false) return { error: uit.fout };
        revalidatePath(PAD);
        return { data: { letOp: uit.letOp } };
    } catch (e) {
        console.error('[bestellijst] ophaaltijd zetten mislukt:', e instanceof Error ? e.message : e);
        return { error: 'De tijd opslaan lukte niet. Probeer het nog eens.' };
    }
}
