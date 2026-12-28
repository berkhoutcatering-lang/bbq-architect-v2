/**
 * Server actions van het mailscherm. Versturen gebeurt alleen hier, na een klik.
 * Elke actie zoekt zelf uit wie er ingelogd is; een mail-id van een ander doet niets.
 */
'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { mailBestelling, type MailUitslag } from '@/lib/kantoor/bestellen/klaarzetten';
import { laadModi, modusVan } from '@/lib/kantoor/schaduw';
import { GmailToegangFout } from '@/lib/souschef/gmail';
import { leesFeiten, leesTekst, vanMij, vindMailBijlage } from '@/lib/mail/bericht';
import { schrijfMailConcept } from '@/lib/mail/concepten';
import { KEURSTANDEN, type BestellingBedragen } from '@/lib/mail/controle';
import { maakDeur } from '@/lib/mail/deur';
import { metLeerlog, telStand, type Leerregel, type Stand } from '@/lib/mail/leerlog';
import { bewaarLeerregel, laadBestellingen, leesConcept } from '@/lib/mail/leerlogServer';
import { adresKop } from '@/lib/mail/mime';
import type { KistjeStand } from '@/lib/mail/kistje';
import { factuurNaarKistje } from '@/lib/mail/factuurServer';
import { maakOpslag } from '@/lib/mail/opslag';
import { haalTreffers, type NieuweRij } from '@/lib/mail/ophalen';
import { mailRonde } from '@/lib/mail/ronde';
import { mailSessie, type MailSessie } from '@/lib/mail/sessie';
import { beginVanDag } from '@/lib/mail/scherm';
import { sorteerMetRegels, type Map } from '@/lib/mail/sorteer';
import { isNogNietOpgehaald } from '@/lib/mail/sync';
import { zonderCitaat } from '@/lib/mail/tekst';
import { handelAf, maakOngedaan, verplaats, verstuurAntwoord, verstuurNieuw, zetTerugOpen, type Uitslag } from '@/lib/mail/versturen';
import { entityHref } from '@/lib/related-entities';
import { createServerSupabase } from '@/lib/supabase-server';
import { BESTELLINGEN_HREF, bestellingHref } from '@/lib/winkel/bestellingLink';

const LIJST_VELDEN = 'id, van_naam, van_email, aan, onderwerp, ontvangen_at, stukje, heeft_bijlage, map, map_reden, prio, status, afgehandeld_hoe, factuur_bedrag_cents, factuur_datum, factuur_gelezen_at, kistje:factuur_uitlezing->kistje';

export interface MailRij {
    id: string; van_naam: string | null; van_email: string; aan: string; onderwerp: string; ontvangen_at: string; stukje: string;
    heeft_bijlage: boolean; map: Map; map_reden: string | null; prio: number; status: 'open' | 'bezig' | 'afgehandeld'; afgehandeld_hoe: string | null;
    factuur_bedrag_cents: number | null; factuur_datum: string | null; factuur_gelezen_at: string | null;
    kistje?: KistjeStand | null;
}

type Sessie = Extract<MailSessie, { ok: true }>;
const UUID = z.string().uuid();
const VERLOPEN = { ok: false as const, fout: 'Je Gmail-koppeling is verlopen. Koppel opnieuw en probeer het nog eens.', koppelen: true };

async function met<T>(f: (s: Sessie) => Promise<T>): Promise<T | { ok: false; fout: string; koppelen?: boolean }> {
    const s = await mailSessie();
    if (s.ok === false) return s.reden === 'koppelen' ? VERLOPEN : { ok: false, fout: 'Log opnieuw in.' };
    try {
        return await f(s);
    } catch (e) {
        if (e instanceof GmailToegangFout) return VERLOPEN;
        console.error('[mailbox/actie]', e instanceof Error ? e.message : e);
        return { ok: false, fout: 'Dat is niet gelukt. Probeer het zo opnieuw.' };
    }
}

/* ── Lijst ─────────────────────────────────────────────────────────────── */

export interface LijstUitslag { ok: true; mails: MailRij[]; afgehandeldVandaag: number }

export async function laadLijst(): Promise<LijstUitslag | { ok: false; fout: string }> {
    /* Alleen de database, geen Gmail: de lijst werkt ook als de koppeling verlopen is. RLS toont alleen zijn eigen mail. */
    const sb = await createServerSupabase();
    const { data: { user } } = await sb.auth.getUser();
    if (!user) return { ok: false, fout: 'Log opnieuw in.' };
    const begin = beginVanDag(new Date()).toISOString();
    /* Overig apart: een berg nieuwsbrieven mag de aanvragen, offertes, facturen en vragen nooit uit de lijst drukken. */
    const wachtend = () => sb.from('mail_berichten').select(LIJST_VELDEN).eq('user_id', user.id).in('status', ['open', 'bezig']).order('ontvangen_at', { ascending: false });
    const [open, overig, verstuurd, vandaag] = await Promise.all([
        wachtend().neq('map', 'overig').limit(300),
        wachtend().eq('map', 'overig').limit(150),
        sb.from('mail_berichten').select(LIJST_VELDEN).eq('user_id', user.id).eq('map', 'verstuurd').order('ontvangen_at', { ascending: false }).limit(50),
        sb.from('mail_berichten').select('id', { count: 'exact', head: true }).eq('user_id', user.id).eq('status', 'afgehandeld').not('map', 'in', '(verstuurd,overig)')
            .in('afgehandeld_hoe', ['verstuurd', 'klaar', 'kistje', 'betaald', 'gelezen', 'gmail']).gte('afgehandeld_at', begin),
    ]);
    if (open.error || overig.error) return { ok: false, fout: 'De mail kon niet geladen worden.' };
    return { ok: true, mails: [...(open.data ?? []), ...(overig.data ?? []), ...(verstuurd.data ?? [])] as unknown as MailRij[], afgehandeldVandaag: vandaag.count ?? 0 };
}

/** Eén rij, ook als hij al afgehandeld is (link vanaf een klantpagina). Alleen de database; RLS toont alleen zijn eigen mail. */
export async function eenMail(id: string): Promise<MailRij | null> {
    if (!UUID.safeParse(id).success) return null;
    const sb = await createServerSupabase();
    const { data } = await sb.from('mail_berichten').select(LIJST_VELDEN).eq('id', id).maybeSingle();
    return (data as unknown as MailRij | null) ?? null;
}

/** Klanten met een e-mailadres, voor de ontvanger van een nieuwe mail. */
export async function zoekOntvangers(q: string): Promise<{ id: number; naam: string; email: string }[]> {
    const zoek = q.trim().replace(/[%_,()]/g, ' ').trim().slice(0, 80);
    if (zoek.length < 2) return [];
    const sb = await createServerSupabase();
    const { data } = await sb.from('klanten').select('id, naam, email').or(`naam.ilike.%${zoek}%,email.ilike.%${zoek}%,bedrijf.ilike.%${zoek}%`).neq('email', '').order('naam').limit(8);
    return ((data ?? []) as { id: number; naam: string; email: string | null }[]).filter((k) => !!k.email).map((k) => ({ id: k.id, naam: k.naam, email: String(k.email) }));
}

/* ── Eén mail openen ───────────────────────────────────────────────────── */

export interface OpenMail {
    ok: true;
    tekst: string;
    gesprek: { van: string; wanneer: string; tekst: string; vanMij: boolean }[];
    /** teOpenen: een pdf of plaatje, dat kan in beeld. De rest is alleen te downloaden. */
    bijlagen: { deel: string; naam: string; soort: string; teOpenen: boolean }[];
    concept: { id: string; onderwerp: string; tekst: string; vragen: string; steunt_op: string } | null;
    /** Waar de bedragen in het concept tegen gelegd worden. Null als de bestellingen niet te lezen waren: dan geen controle. `tonen`: mag de regel op het scherm? */
    controle: { tonen: boolean; bestellingen: BestellingBedragen[] } | null;
    buren: { soort: string; label: string; href: string }[];
}

/** De controle is extra: lukt het lezen niet, dan opent de mail gewoon, zonder regel. */
async function laadControle(s: Sessie, vanEmail: string, orderId: number | null): Promise<OpenMail['controle']> {
    try {
        const [modi, bestellingen] = await Promise.all([laadModi(s.svc), laadBestellingen(s.sb, s.orgId, vanEmail, orderId)]);
        return { tonen: modusVan(modi, 'klantmail') === 'echt', bestellingen };
    } catch (e) {
        console.error('[mailbox/controle]', e instanceof Error ? e.message : e);
        return null;
    }
}

export async function leesMail(id: string) {
    if (!UUID.safeParse(id).success) return { ok: false as const, fout: 'Onbekende mail.' };
    return met<OpenMail | { ok: false; fout: string }>(async (s) => {
        const { data: rij } = await s.sb.from('mail_berichten')
            .select('gmail_id, thread_id, van_email, klant_id, lead_id, offerte_id, event_id, winkel_order_id, leverancier_id').eq('id', id).maybeSingle();
        if (!rij) return { ok: false, fout: 'Deze mail is niet gevonden.' };
        const [gesprekRuw, concept, klant, lead, offerte, event, order, leverancier, controle] = await Promise.all([
            s.gmail.haalGesprek(rij.thread_id as string),
            s.sb.from('mail_concepten').select('id, onderwerp, tekst, vragen, steunt_op').eq('mail_id', id).eq('status', 'klaar').maybeSingle(),
            rij.klant_id ? s.sb.from('klanten').select('id, naam').eq('id', rij.klant_id).maybeSingle() : null,
            rij.lead_id ? s.sb.from('leads').select('id, naam').eq('id', rij.lead_id).maybeSingle() : null,
            rij.offerte_id ? s.sb.from('offertes').select('id, nummer').eq('id', rij.offerte_id).maybeSingle() : null,
            rij.event_id ? s.sb.from('events').select('id, name').eq('id', rij.event_id).maybeSingle() : null,
            rij.winkel_order_id ? s.sb.from('winkel_orders').select('id, nummer').eq('id', rij.winkel_order_id).maybeSingle() : null,
            rij.leverancier_id ? s.sb.from('leveranciers').select('id, naam').eq('id', rij.leverancier_id).maybeSingle() : null,
            laadControle(s, String(rij.van_email ?? ''), (rij.winkel_order_id as number | null) ?? null),
        ]);
        const deMail = gesprekRuw.find((b) => b.id === rij.gmail_id);
        if (!deMail) return { ok: false, fout: 'Deze mail staat niet meer in Gmail.' };
        const feiten = leesFeiten(deMail);
        const buren: OpenMail['buren'] = [];
        if (klant?.data) buren.push({ soort: 'Klant', label: String(klant.data.naam ?? 'Klant'), href: entityHref('klant', klant.data.id as number, String(klant.data.naam ?? '')) });
        if (lead?.data) buren.push({ soort: 'Aanvraag', label: String(lead.data.naam ?? 'Aanvraag'), href: entityHref('lead', lead.data.id as number) });
        if (offerte?.data) buren.push({ soort: 'Offerte', label: String(offerte.data.nummer ?? offerte.data.id), href: entityHref('offerte', offerte.data.id as number) });
        if (event?.data) buren.push({ soort: 'Event', label: String(event.data.name ?? 'Event'), href: entityHref('event', event.data.id as number) });
        if (order?.data) buren.push({ soort: 'Bestelling', label: String(order.data.nummer ?? order.data.id), href: order.data.nummer ? bestellingHref(String(order.data.nummer)) : BESTELLINGEN_HREF });
        if (leverancier?.data) buren.push({ soort: 'Leverancier', label: String(leverancier.data.naam ?? 'Leverancier'), href: '/leveranciers' });
        return {
            ok: true,
            tekst: leesTekst(deMail).slice(0, 60_000),
            gesprek: gesprekRuw.filter((b) => b.id !== rij.gmail_id).map((b) => {
                const f = leesFeiten(b);
                return { van: vanMij(f) ? 'Jij' : (f.vanNaam ?? f.vanEmail), wanneer: f.ontvangen.toISOString(), tekst: zonderCitaat(leesTekst(b)).slice(0, 8000), vanMij: vanMij(f) };
            }),
            bijlagen: feiten.bijlagen.map((b) => ({ ...b, teOpenen: !!vindMailBijlage(deMail, b.deel)?.inBeeld })),
            concept: (concept.data as OpenMail['concept']) ?? null,
            controle,
            buren,
        };
    });
}

/* ── Versturen en afhandelen ───────────────────────────────────────────── */

const Antwoord = z.object({
    mailId: UUID,
    onderwerp: z.string().trim().min(1, 'Onderwerp ontbreekt').max(300),
    tekst: z.string().trim().min(1, 'Tekst ontbreekt').max(20000),
    vanAdres: z.string().email(),
    /** Het concept dat op zijn scherm stond, en wat de controle daarvan vond. Alleen voor de telling; klopt het niet, dan gaat de mail toch weg. */
    concept: z.object({ id: UUID, controle: z.enum([...KEURSTANDEN, 'niet_gedraaid']), oordeel: z.enum(['terecht', 'onterecht']).nullable() }).nullable().catch(null),
});

/** Het van-adres moet echt een adres van hem zijn (Gmail-adres of geverifieerd alias); de naam komt uit Gmail of de instellingen. */
async function afzender(s: Sessie, adres: string): Promise<string | null> {
    const adressen = await s.gmail.verstuurAdressen();
    const kies = adressen.find((a) => a.adres === adres.toLowerCase() && a.geverifieerd);
    if (!kies) return null;
    const { data } = await s.sb.from('settings').select('bedrijfsnaam').eq('organization_id', s.orgId).maybeSingle();
    /* Met de serversleutel: de ingelogde gebruiker mag zelf niets in de mailtabellen schrijven. */
    await s.svc.from('mail_stand').update({ van_adres: kies.adres }).eq('user_id', s.userId);
    return adresKop(kies.naam ?? (data?.bedrijfsnaam as string | undefined), kies.adres);
}

export async function verstuur(input: unknown): Promise<Uitslag> {
    const p = Antwoord.safeParse(input);
    if (!p.success) return { ok: false, fout: p.error.issues[0]?.message ?? 'Controleer het antwoord.' };
    return met<Uitslag>(async (s) => {
        const van = await afzender(s, p.data.vanAdres);
        if (!van) return { ok: false, fout: 'Vanaf dit adres kun je niet versturen.' };
        const wie = { userId: s.userId, orgId: s.orgId };
        const c = p.data.concept;
        const deur = metLeerlog(maakDeur(s.svc, s.userId, s.orgId), {
            lees: (mailId) => leesConcept(s.svc, { ...wie, mailId, conceptId: c?.id ?? null }), bewaar: (r) => bewaarLeerregel(s.svc, wie, r),
            controle: c?.controle ?? 'niet_gedraaid', oordeel: c?.oordeel ?? null,
        });
        return verstuurAntwoord(deur, s.gmail, { mailId: p.data.mailId, onderwerp: p.data.onderwerp, tekst: p.data.tekst, van });
    });
}

const Nieuw = z.object({
    aan: z.string().trim().email('Dat is geen geldig e-mailadres'),
    aanNaam: z.string().trim().max(200).nullable(),
    onderwerp: z.string().trim().min(1, 'Onderwerp ontbreekt').max(300),
    tekst: z.string().trim().min(1, 'Tekst ontbreekt').max(20000),
    vanAdres: z.string().email(),
    klantId: z.number().int().positive().nullable(),
    /** Een klaargezette bestelling, met de versie die in de tekst staat. */
    bestelling: z.object({ id: UUID, versie: z.string().min(1).max(40), /** "Toch versturen", na de waarschuwing dat hij misschien al weg is. */ toch: z.boolean().optional() }).nullable().default(null),
});

export async function nieuweMail(input: unknown): Promise<MailUitslag> {
    const p = Nieuw.safeParse(input);
    if (!p.success) return { ok: false, fout: p.error.issues[0]?.message ?? 'Controleer de mail.' };
    return met<MailUitslag>(async (s) => {
        const van = await afzender(s, p.data.vanAdres);
        if (!van) return { ok: false, fout: 'Vanaf dit adres kun je niet versturen.' };
        /* Een klant-id telt alleen als die klant van deze organisatie is. */
        const klant = p.data.klantId ? (await s.sb.from('klanten').select('id').eq('id', p.data.klantId).eq('organization_id', s.orgId).maybeSingle()).data : null;
        const stuur = () => verstuurNieuw(maakDeur(s.svc, s.userId, s.orgId), s.gmail, { aan: p.data.aan, aanNaam: p.data.aanNaam ?? null, onderwerp: p.data.onderwerp, tekst: p.data.tekst, van, klantId: (klant?.id as number | undefined) ?? null });
        if (!p.data.bestelling) return stuur();
        /* Nog een keer kijken of hij zo klaarstaat: deze mail kan in twee tabbladen open staan. */
        const uit = await mailBestelling(s.sb, s.orgId, p.data.bestelling, p.data.aan, stuur);
        for (const pad of ['/inkoop', '/winkel/bestellijst', '/kantoor']) revalidatePath(pad);
        return uit;
    });
}

export async function afhandelen(mailId: string, hoe: 'klaar' | 'gelezen' | 'betaald'): Promise<Uitslag> {
    if (!UUID.safeParse(mailId).success || !['klaar', 'gelezen', 'betaald'].includes(hoe)) return { ok: false, fout: 'Onbekende mail.' };
    return met<Uitslag>((s) => handelAf(maakDeur(s.svc, s.userId, s.orgId), s.gmail, mailId, hoe));
}

export async function ongedaan(mailId: string): Promise<Uitslag> {
    if (!UUID.safeParse(mailId).success) return { ok: false, fout: 'Onbekende mail.' };
    return met<Uitslag>((s) => maakOngedaan(maakDeur(s.svc, s.userId, s.orgId), s.gmail, mailId));
}

/** Een afgehandelde mail terug bij wachtend. */
export async function terugOpen(mailId: string): Promise<Uitslag> {
    if (!UUID.safeParse(mailId).success) return { ok: false, fout: 'Onbekende mail.' };
    return met<Uitslag>((s) => zetTerugOpen(maakDeur(s.svc, s.userId, s.orgId), s.gmail, mailId));
}

export async function verplaatsMail(mailId: string, map: string): Promise<Uitslag> {
    if (!UUID.safeParse(mailId).success || !['aanvragen', 'offertes', 'facturen', 'vragen', 'overig'].includes(map)) return { ok: false, fout: 'Onbekend mapje.' };
    return met<Uitslag>((s) => verplaats(maakDeur(s.svc, s.userId, s.orgId), s.gmail, mailId, map as Exclude<Map, 'verstuurd'>));
}

export async function naarKistje(mailId: string): Promise<{ ok: true; alBewaard: boolean; nakijken: string[] } | { ok: false; fout: string; koppelen?: boolean }> {
    if (!UUID.safeParse(mailId).success) return { ok: false, fout: 'Onbekende mail.' };
    return met(async (s) => {
        const r = await factuurNaarKistje(s.svc, s.gmail, { userId: s.userId, mailId });
        if (r.ok === false) return r;
        const af = await handelAf(maakDeur(s.svc, s.userId, s.orgId), s.gmail, mailId, 'kistje');
        return af.ok === false ? af : r;
    });
}

export async function andersSchrijven(mailId: string, opdracht: string): Promise<{ ok: true; concept: OpenMail['concept'] } | { ok: false; fout: string; koppelen?: boolean }> {
    if (!UUID.safeParse(mailId).success) return { ok: false, fout: 'Onbekende mail.' };
    const wens = opdracht.trim().slice(0, 500);
    return met(async (s) => {
        const r = await schrijfMailConcept(s.svc, s.gmail, { userId: s.userId, orgId: s.orgId, mailId, opdracht: wens || 'Schrijf een antwoord op deze mail.' });
        if (r.ok === false) return { ok: false as const, fout: r.fout };
        const { data } = await s.sb.from('mail_concepten').select('id, onderwerp, tekst, vragen, steunt_op').eq('mail_id', mailId).eq('status', 'klaar').maybeSingle();
        return { ok: true as const, concept: (data as OpenMail['concept']) ?? null };
    });
}

/** De tussenstand voor het tabblad Schrijfstijl. Null als hij niet te lezen is. RLS toont alleen zijn eigen regels. */
export async function conceptStand(): Promise<Stand | null> {
    const sb = await createServerSupabase();
    const { data, error } = await sb.from('mail_leerlog').select('verschil, bedrag_anders, controle, oordeel').order('created_at', { ascending: false }).limit(1000);
    if (error) { console.error('[mailbox/stand]', error.message); return null; }
    return telStand(data as Pick<Leerregel, 'verschil' | 'bedrag_anders' | 'controle' | 'oordeel'>[]);
}

/* ── Adressen en zoeken ────────────────────────────────────────────────── */

export async function vanAdressen(): Promise<{ ok: true; adressen: { adres: string; naam: string | null }[]; gekozen: string | null } | { ok: false; fout: string; koppelen?: boolean }> {
    return met(async (s) => {
        const [alle, stand, instellingen] = await Promise.all([
            s.gmail.verstuurAdressen(),
            s.sb.from('mail_stand').select('van_adres').eq('user_id', s.userId).maybeSingle(),
            s.sb.from('settings').select('email').eq('organization_id', s.orgId).maybeSingle(),
        ]);
        const bruikbaar = alle.filter((a) => a.geverifieerd);
        const bewaard = (stand.data?.van_adres as string | null) ?? null;
        const zakelijk = String(instellingen.data?.email ?? '').toLowerCase();
        /* Eerder gekozen → het zakelijke adres uit de instellingen (als dat een geverifieerd alias is) → Gmail's standaard. */
        const gekozen = bruikbaar.find((a) => a.adres === bewaard) ?? bruikbaar.find((a) => a.adres === zakelijk) ?? bruikbaar.find((a) => a.standaard) ?? bruikbaar[0];
        return { ok: true as const, adressen: bruikbaar.map((a) => ({ adres: a.adres, naam: a.naam })), gekozen: gekozen?.adres ?? null };
    });
}

/** Zoeken over al zijn mail (Gmail-zoeken). Wat nog niet in de lijst stond komt erbij als "van vóór de start", zodat het te openen is. */
export async function zoekMail(q: string): Promise<{ ok: true; mails: MailRij[] } | { ok: false; fout: string; koppelen?: boolean }> {
    const zoek = q.trim().slice(0, 200);
    if (zoek.length < 2) return { ok: true, mails: [] };
    return met(async (s) => {
        const ids = await s.gmail.lijstBerichten(zoek, 25);
        if (!ids.length) return { ok: true as const, mails: [] };
        const onbekend = async () => {
            const { data: bekend } = await s.sb.from('mail_berichten').select('gmail_id').in('gmail_id', ids);
            return ids.filter((id) => !(bekend ?? []).some((b) => b.gmail_id === id));
        };
        let nieuw = await onbekend();
        if (nieuw.length) {
            /* De korte vorm (een derde van de kosten bij Google), behalve waar een bijlage in zit. */
            const alle = await haalTreffers(s.gmail, zoek, nieuw);
            /* Nieuwe mail die de ophaalronde nog niet zag, mag hier niet als "van vóór de start" worden weggezet:
               dan komt hij nooit meer als wachtend binnen. Eerst ophalen; wat daarna nog ontbreekt slaan we over. */
            const { data: stand } = await s.sb.from('mail_stand').select('laatst_opgehaald_at').eq('user_id', s.userId).maybeSingle();
            const laatst = stand?.laatst_opgehaald_at ? new Date(stand.laatst_opgehaald_at as string) : null;
            if (alle.some((f) => isNogNietOpgehaald(f, laatst))) {
                try {
                    /* Loopt er al een ronde, dan doet deze niets; wat daarna nog ontbreekt slaan we hieronder over. */
                    await mailRonde(s.svc, s.gmail, { userId: s.userId, orgId: s.orgId, maxConcepten: 0, maxMs: 15_000 });
                } catch (e) {
                    if (e instanceof GmailToegangFout) throw e;
                    console.error('[mailbox/zoeken-ophalen]', e instanceof Error ? e.message : e);
                }
                nieuw = await onbekend();
            }
            const feiten = alle.filter((f) => nieuw.includes(f.gmailId) && !isNogNietOpgehaald(f, laatst));
            const opslag = maakOpslag(s.svc, s.userId, s.orgId);
            const ctx = await opslag.context(feiten);
            const geen = { klantId: null, leadId: null, offerteId: null, eventId: null, winkelOrderId: null, leverancierId: null };
            const rijen: NieuweRij[] = feiten.map((f) => {
                const c = ctx.get(f.gmailId);
                const regel = c ? sorteerMetRegels(f, c.sorteer) : (vanMij(f) ? { map: 'verstuurd' as const, reden: 'Door jou verstuurd' } : null);
                const keuze = { ...(regel ?? { map: 'vragen' as const, reden: 'Gevonden met zoeken' }), bron: 'regel' as const };
                return { feiten: f, keuze, koppels: c?.koppels ?? geen, status: 'afgehandeld', hoe: keuze.map === 'verstuurd' ? 'verstuurd' : 'voor_start' };
            });
            await opslag.voegToe(rijen);
        }
        const { data } = await s.sb.from('mail_berichten').select(LIJST_VELDEN).in('gmail_id', ids).order('ontvangen_at', { ascending: false });
        return { ok: true as const, mails: (data ?? []) as unknown as MailRij[] };
    });
}
