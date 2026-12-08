// De echte opslag achter haalMailOp: Supabase met de serversleutel, altijd gefilterd op de eigenaar.
import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { vanMij, type MailFeiten } from './bericht';
import type { Koppels, MailOpslag, NieuweRij } from './ophalen';
import { isAanvraagformulier, prioriteit, type Map as Mapje, type SorteerContext } from './sorteer';
import type { Bestaand } from './sync';

const uniek = <T,>(x: T[]) => [...new Set(x)];
const stukken = <T,>(x: T[], n: number) => Array.from({ length: Math.ceil(x.length / n) }, (_, i) => x.slice(i * n, i * n + n));

/**
 * Een lange lijst in stukken die elk in één vraag aan de database passen. Honderden adressen of Message-ID's
 * in één keer maken het adres van de vraag te lang; dan mislukt de hele ophaalronde.
 */
function passend<T extends string | number>(waarden: T[], maxTekens = 2500, maxAantal = 150): T[][] {
    const uit: T[][] = [];
    let huidig: T[] = [];
    let tekens = 0;
    for (const w of waarden) {
        const n = String(w).length + 1;
        if (huidig.length && (tekens + n > maxTekens || huidig.length >= maxAantal)) { uit.push(huidig); huidig = []; tekens = 0; }
        huidig.push(w);
        tekens += n;
    }
    if (huidig.length) uit.push(huidig);
    return uit;
}

/** Dezelfde vraag per stuk van een lange lijst, de antwoorden bij elkaar. */
async function perStuk<T, W extends string | number>(waarden: W[], vraag: (deel: W[]) => PromiseLike<{ data: T[] | null }>): Promise<{ data: T[] }> {
    const data: T[] = [];
    for (const deel of passend(waarden)) data.push(...((await vraag(deel)).data ?? []));
    return { data };
}

/** sligro.nl → sligro; mail.hanos.nl → hanos. Alleen voor het herkennen van een leverancier. */
function domeinNaam(email: string): string {
    const delen = (email.split('@')[1] ?? '').split('.');
    return (delen.length >= 2 ? delen[delen.length - 2] : '').replace(/[^a-z0-9]/g, '');
}
const kaal = (s: string) => s.toLowerCase().replace(/\b(b\.?v\.?|v\.?o\.?f\.?|groothandel|slagerij)\b/g, '').replace(/[^a-z0-9]/g, '');

export function maakOpslag(svc: SupabaseClient, userId: string, orgId: string): MailOpslag {
    return {
        async stand() {
            const { data } = await svc.from('mail_stand').select('history_id, labels').eq('user_id', userId).maybeSingle();
            return data ? { historyId: (data.history_id as string | null) ?? null, labels: (data.labels as Record<string, string>) ?? {} } : null;
        },
        async bewaarStand(s) {
            const nu = new Date().toISOString();
            const { error } = await svc.from('mail_stand').upsert({
                user_id: userId, organization_id: orgId, history_id: s.historyId, labels: s.labels, laatst_opgehaald_at: nu,
                ...(s.eersteKeer ? { eerste_sync_at: nu } : {}),
            }, { onConflict: 'user_id' });
            if (error) throw new Error(error.message);
        },
        async bestaand(o) {
            const velden = 'id, gmail_id, thread_id, message_id_header, status, van_mij';
            const rijen = new Map<string, Bestaand>();
            const zoek = async (kolom: string, waarden: string[]) => {
                for (const deel of passend(uniek(waarden))) {
                    const { data, error } = await svc.from('mail_berichten').select(velden).eq('user_id', userId).in(kolom, deel);
                    if (error) throw new Error(error.message);
                    for (const r of data ?? []) {
                        rijen.set(r.id as string, { id: r.id as string, gmailId: r.gmail_id as string, threadId: r.thread_id as string, messageId: (r.message_id_header as string | null) ?? null, status: r.status as string, vanMij: !!r.van_mij });
                    }
                }
            };
            await zoek('gmail_id', o.gmailIds);
            await zoek('thread_id', o.threadIds);
            await zoek('message_id_header', o.messageIds);
            return [...rijen.values()];
        },
        async context(feiten) {
            const uit = new Map<string, { sorteer: SorteerContext; koppels: Koppels }>();
            const adressen = uniek(feiten.filter((f) => !vanMij(f)).map((f) => f.vanEmail).filter(Boolean));
            if (!adressen.length) return uit;
            const threads = uniek(feiten.map((f) => f.threadId));
            const vandaag = new Date().toISOString().slice(0, 10);
            const [regels, klanten, leads, orders, leveranciers, offerteGesprekken] = await Promise.all([
                perStuk(adressen, (d) => svc.from('mail_regels').select('van_email, map').eq('user_id', userId).in('van_email', d)),
                perStuk(adressen, (d) => svc.from('klanten').select('id, email').eq('organization_id', orgId).in('email', d)),
                perStuk(adressen, (d) => svc.from('leads').select('id, email, status, offerte_id, klant_id').eq('organization_id', orgId).in('email', d).order('created_at', { ascending: false })),
                perStuk(adressen, (d) => svc.from('winkel_orders').select('id, contact_email').eq('organization_id', orgId).in('contact_email', d).order('created_at', { ascending: false })),
                svc.from('leveranciers').select('id, naam, email').eq('organization_id', orgId),
                perStuk(threads, (d) => svc.from('mail_berichten').select('thread_id, offerte_id').eq('user_id', userId).eq('map', 'offertes').in('thread_id', d)),
            ]);
            const klantIds = uniek([...(klanten.data ?? []).map((k) => k.id as number), ...(leads.data ?? []).map((l) => l.klant_id as number | null).filter((x): x is number => x != null)]);
            const [offertes, events] = klantIds.length ? await Promise.all([
                perStuk(klantIds, (d) => svc.from('offertes').select('id, klant_id, status').eq('organization_id', orgId).in('klant_id', d).eq('status', 'verzonden').order('id', { ascending: false })),
                perStuk(klantIds, (d) => svc.from('events').select('id, klant_id, date').eq('organization_id', orgId).in('klant_id', d).gte('date', vandaag)),
            ]) : [{ data: [] }, { data: [] }];
            const eigenAfzender = (process.env.RESEND_FROM_EMAIL ?? '').match(/<([^>]+)>/)?.[1]?.toLowerCase() ?? (process.env.RESEND_FROM_EMAIL ?? '').toLowerCase();

            for (const f of feiten) {
                const adres = f.vanEmail;
                const mijnKlanten = (klanten.data ?? []).filter((k) => String(k.email ?? '').toLowerCase() === adres);
                const mijnLeads = (leads.data ?? []).filter((l) => String(l.email ?? '').toLowerCase() === adres);
                const openLead = mijnLeads.find((l) => (l.status === 'nieuw' || l.status === 'in_gesprek') && l.offerte_id == null);
                const klantId = (mijnKlanten.length === 1 ? (mijnKlanten[0].id as number) : (mijnLeads[0]?.klant_id as number | null | undefined)) ?? null;
                const mijnOffertes = klantId != null ? (offertes.data ?? []).filter((o) => o.klant_id === klantId) : [];
                const leadMetOfferte = mijnLeads.find((l) => l.status === 'offerte' && l.offerte_id != null);
                const mijnEvents = klantId != null ? (events.data ?? []).filter((e) => e.klant_id === klantId) : [];
                const mijnOrders = (orders.data ?? []).filter((o) => String(o.contact_email ?? '').toLowerCase() === adres);
                const opEmail = (leveranciers.data ?? []).filter((l) => String(l.email ?? '').toLowerCase() === adres);
                const dn = domeinNaam(adres);
                const opNaam = dn.length >= 4 ? (leveranciers.data ?? []).filter((l) => kaal(String(l.naam ?? '')) === dn) : [];
                const leverancier = opEmail.length === 1 ? opEmail[0] : opNaam.length === 1 ? opNaam[0] : null;
                const gesprek = (offerteGesprekken.data ?? []).find((g) => g.thread_id === f.threadId);
                const regel = (regels.data ?? []).find((r) => r.van_email === adres);

                uit.set(f.gmailId, {
                    sorteer: {
                        eigenRegel: (regel?.map as SorteerContext['eigenRegel']) ?? null,
                        isAanvraagformulier: isAanvraagformulier(f, eigenAfzender),
                        openLeadZonderOfferte: !!openLead,
                        openOfferte: mijnOffertes.length > 0 || !!leadMetOfferte,
                        gesprekOverOfferte: !!gesprek,
                        isLeverancier: opEmail.length > 0 || opNaam.length > 0,
                    },
                    /* Alleen bij een zekere match; anders leeg. */
                    koppels: {
                        klantId,
                        leadId: ((openLead ?? leadMetOfferte ?? (mijnLeads.length === 1 ? mijnLeads[0] : null))?.id as number | undefined) ?? null,
                        offerteId: (mijnOffertes.length === 1 ? (mijnOffertes[0].id as number) : (leadMetOfferte?.offerte_id as number | undefined) ?? (gesprek?.offerte_id as number | null | undefined)) ?? null,
                        eventId: mijnEvents.length === 1 ? (mijnEvents[0].id as number) : null,
                        winkelOrderId: mijnOrders.length === 1 ? (mijnOrders[0].id as number) : null,
                        leverancierId: (leverancier?.id as number | undefined) ?? null,
                    },
                });
            }
            return uit;
        },
        async voegToe(rijen: NieuweRij[]) {
            const nu = new Date().toISOString();
            for (const deel of stukken(rijen, 200)) {
                const { error } = await svc.from('mail_berichten').upsert(deel.map((r) => ({
                    organization_id: orgId, user_id: userId,
                    gmail_id: r.feiten.gmailId, thread_id: r.feiten.threadId, message_id_header: r.feiten.messageId,
                    van_naam: r.feiten.vanNaam, van_email: r.feiten.vanEmail, aan: r.feiten.aan.slice(0, 1000),
                    onderwerp: r.feiten.onderwerp.slice(0, 500), ontvangen_at: r.feiten.ontvangen.toISOString(), stukje: r.feiten.stukje,
                    heeft_bijlage: r.feiten.bijlagen.length > 0, van_mij: vanMij(r.feiten),
                    map: r.keuze.map, map_reden: r.keuze.reden, map_bron: r.keuze.bron, prio: prioriteit(r.keuze.map as Mapje),
                    status: r.status, afgehandeld_at: r.status === 'afgehandeld' ? nu : null, afgehandeld_hoe: r.hoe,
                    klant_id: r.koppels.klantId, lead_id: r.koppels.leadId, offerte_id: r.koppels.offerteId,
                    event_id: r.koppels.eventId, winkel_order_id: r.koppels.winkelOrderId, leverancier_id: r.koppels.leverancierId,
                })), { onConflict: 'user_id,gmail_id', ignoreDuplicates: true });
                if (error) throw new Error(error.message);
            }
        },
        async handelAfGmail(ids) {
            const { error } = await svc.from('mail_berichten')
                .update({ status: 'afgehandeld', afgehandeld_at: new Date().toISOString(), afgehandeld_hoe: 'gmail', updated_at: new Date().toISOString() })
                .eq('user_id', userId).in('status', ['open', 'bezig']).in('id', ids);
            if (error) throw new Error(error.message);
        },
        async laatOudeClaimsLos(ouderDan) {
            const { error } = await svc.from('mail_berichten').update({ status: 'open', updated_at: new Date().toISOString() })
                .eq('user_id', userId).eq('status', 'bezig').lt('updated_at', ouderDan.toISOString());
            if (error) throw new Error(error.message);
        },
    };
}
