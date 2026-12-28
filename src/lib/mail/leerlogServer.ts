// De databasekant van het mail-leerlog. Schrijven kan alleen met de serversleutel, dus overal gefilterd op de eigenaar.
import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { leesTekst, vanMij, leesFeiten } from './bericht';
import { keurConcept, type BestellingBedragen } from './controle';
import { GmailStatusFout, GmailTeDrukFout, type Gmail } from './gmailApi';
import { eigenTekst, koppelAntwoorden, vergelijkConcept, type ConceptWas, type Leerregel } from './leerlog';
import { GmailToegangFout } from '@/lib/souschef/gmail';

const moet = (error: { message: string } | null) => { if (error) throw new Error(error.message); };
const uur = 3_600_000;

/** De bedragen van de laatste drie bestellingen van deze afzender, plus de gekoppelde. Een mislukte betaling is geen bestelling. */
export async function laadBestellingen(sb: SupabaseClient, orgId: string, vanEmail: string, orderId: number | null): Promise<BestellingBedragen[]> {
    const velden = 'id, totaal_cents, rest_cents, winkel_order_regels(stuk_cents, bedrag_cents)';
    const van = () => sb.from('winkel_orders').select(velden).eq('organization_id', orgId).not('status', 'in', '(afgebroken,mislukt,verlopen)');
    const [recent, eigen] = await Promise.all([
        vanEmail ? van().ilike('contact_email', vanEmail.replace(/[\\%_]/g, '\\$&')).order('created_at', { ascending: false }).limit(3) : null,
        orderId ? van().eq('id', orderId) : null,
    ]);
    moet(recent?.error ?? eigen?.error ?? null);
    const rijen = new Map([...(recent?.data ?? []), ...(eigen?.data ?? [])].map((o) => [o.id as number, o]));
    return [...rijen.values()].map((o) => ({
        gekoppeld: o.id === orderId, totaal: Number(o.totaal_cents), rest: o.rest_cents == null ? null : Number(o.rest_cents),
        regels: ((o.winkel_order_regels ?? []) as { stuk_cents: number | null; bedrag_cents: number | null }[]).flatMap((r) => [r.stuk_cents, r.bedrag_cents]).filter((x): x is number => x != null),
    }));
}

/** Zijn handtekening staat onder elk concept en is geen deel van wat de AI schreef. */
async function handtekening(svc: SupabaseClient, orgId: string): Promise<string> {
    const { data } = await svc.from('settings').select('mail_handtekening').eq('organization_id', orgId).maybeSingle();
    return String(data?.mail_handtekening ?? '');
}

/** Precies het concept dat hij voor zich had, ook als een ander tabblad het intussen verving. Alleen van hemzelf en bij deze mail. */
export async function leesConcept(svc: SupabaseClient, o: { userId: string; orgId: string; mailId: string; conceptId: string | null }): Promise<ConceptWas | null> {
    if (!o.conceptId) return null;
    const [{ data, error }, h] = await Promise.all([
        svc.from('mail_concepten').select('id, tekst, mail_berichten!inner(map, organization_id)').eq('id', o.conceptId).eq('mail_id', o.mailId).eq('user_id', o.userId)
            .eq('mail_berichten.organization_id', o.orgId).maybeSingle(),
        handtekening(svc, o.orgId),
    ]);
    moet(error);
    if (!data) return null;
    return { id: data.id as string, tekst: data.tekst as string, map: (data.mail_berichten as unknown as { map: string }).map, handtekening: h };
}

/** Een concept dat al geteld is, blijft zoals het was. */
export async function bewaarLeerregel(svc: SupabaseClient, o: { userId: string; orgId: string }, r: Leerregel): Promise<void> {
    moet((await svc.from('mail_leerlog').upsert({ user_id: o.userId, organization_id: o.orgId, ...r }, { onConflict: 'concept_id', ignoreDuplicates: true })).error);
}

export interface GmailTelling { geteld: number; /** Lukte nu niet; morgen opnieuw. */ mislukt?: number }

/**
 * Antwoorden die hij in Gmail typte naast het concept leggen dat klaarstond. Hooguit `max` gesprekken per keer; wat
 * overblijft komt de volgende ochtend. Kost geen AI. Wist ook regels van meer dan een jaar oud.
 */
export async function telGmailAntwoorden(svc: SupabaseClient, gmail: Pick<Gmail, 'haalGesprek'>, o: { userId: string; orgId: string; nu: Date; max?: number; tijdOp?: () => boolean }): Promise<GmailTelling> {
    moet((await svc.from('mail_leerlog').delete().eq('user_id', o.userId).lt('created_at', new Date(o.nu.getTime() - 365 * 24 * uur).toISOString())).error);

    const sinds = new Date(o.nu.getTime() - 60 * 24 * uur).toISOString();
    const c = await svc.from('mail_concepten').select('id, status, tekst, created_at, mail_berichten!inner(thread_id, map, van_email, winkel_order_id, organization_id)')
        .eq('user_id', o.userId).eq('mail_berichten.organization_id', o.orgId).neq('tekst', '').gte('created_at', sinds).order('created_at', { ascending: false }).limit(300);
    moet(c.error);
    type Mail = { thread_id: string; map: string; van_email: string; winkel_order_id: number | null };
    const concepten = (c.data ?? []).map((r) => ({ id: r.id as string, status: r.status as string, tekst: r.tekst as string, geschreven: Date.parse(r.created_at as string), mail: r.mail_berichten as unknown as Mail }));
    if (!concepten.length) return { geteld: 0 };

    const [antwoorden, geteld, viaApp] = await Promise.all([
        svc.from('mail_berichten').select('gmail_id, thread_id, ontvangen_at, aan').eq('user_id', o.userId).eq('organization_id', o.orgId).eq('map', 'verstuurd').eq('van_mij', true)
            .gte('ontvangen_at', sinds).order('ontvangen_at', { ascending: false }).limit(1000),
        svc.from('mail_leerlog').select('concept_id').eq('user_id', o.userId).order('created_at', { ascending: false }).limit(1000),
        svc.from('mail_berichten').select('thread_id, afgehandeld_at').eq('user_id', o.userId).eq('organization_id', o.orgId).eq('afgehandeld_hoe', 'verstuurd').gte('afgehandeld_at', sinds).order('afgehandeld_at', { ascending: false }).limit(1000),
    ]);
    moet(antwoorden.error ?? geteld.error ?? viaApp.error);
    const al = new Set((geteld.data ?? []).map((r) => r.concept_id as string));
    const paren = koppelAntwoorden(
        concepten.map((x) => ({ id: x.id, status: x.status, gesprek: x.mail.thread_id, geschreven: x.geschreven, klant: x.mail.van_email })),
        (antwoorden.data ?? []).map((r) => ({ gmailId: r.gmail_id as string, gesprek: r.thread_id as string, verstuurd: Date.parse(r.ontvangen_at as string), aan: String(r.aan ?? '') })),
        (viaApp.data ?? []).map((r) => ({ gesprek: r.thread_id as string, op: Date.parse(r.afgehandeld_at as string) })),
    ).filter((p) => !al.has(p.conceptId));
    const max = o.max ?? 10;
    if (!paren.length) return { geteld: 0 };

    const h = await handtekening(svc, o.orgId);
    const tel = async (p: (typeof paren)[number]) => {
        const concept = concepten.find((x) => x.id === p.conceptId)!;
        /* Weigert Gmail dit ene gesprek blijvend, dan is het niet meer te lezen: anders loopt de taak er elke ochtend op vast. */
        const gesprek = await gmail.haalGesprek(p.gesprek).catch((e: unknown) => { if (e instanceof GmailStatusFout && e.status < 500) return []; throw e; });
        const antwoord = gesprek.find((b) => b.id === p.gmailId);
        const eerder = gesprek.filter((b) => Number(b.internalDate) < concept.geschreven).map((b) => ({ tekst: leesTekst(b), vanMij: vanMij(leesFeiten(b)) }));
        const bestellingen = await laadBestellingen(svc, o.orgId, concept.mail.van_email, concept.mail.winkel_order_id);
        await bewaarLeerregel(svc, o, {
            concept_id: concept.id, route: 'gmail', map: concept.mail.map, oordeel: null,
            controle: gesprek.length ? keurConcept(concept.tekst, concept.tekst, { bestellingen, gesprek: eerder }).stand : 'niet_gedraaid',
            /* Weggegooid in Gmail: toch een regel, anders vragen we er elke ochtend opnieuw om. */
            ...vergelijkConcept(concept.tekst, antwoord ? eigenTekst(leesTekst(antwoord)) : '', { route: 'gmail', handtekening: h }),
        });
    };
    let n = 0, mislukt = 0;
    for (const p of paren) {
        /* Eén gesprek dat hapert houdt de rest niet tegen. Hapert er meer, dan ligt het aan Gmail of de database. */
        if (n >= max || mislukt >= 5 || o.tijdOp?.()) break;
        try { await tel(p); n++; } catch (e) {
            if (e instanceof GmailToegangFout || e instanceof GmailTeDrukFout) throw e;
            console.error('[mail/leerlog]', e instanceof Error ? e.message : e);
            mislukt++;
        }
    }
    return { geteld: n, ...(mislukt ? { mislukt } : {}) };
}
