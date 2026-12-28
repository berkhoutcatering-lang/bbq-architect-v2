// Een conceptantwoord voor één mail. Verstuurt nooit: schrijft alleen een rij in mail_concepten.
// Steunt op: wat BBQ Architect over de afzender weet, het gesprek, zijn eerdere antwoorden en de agenda.
import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { schrijfConcept, zoekKlantContext } from '@/lib/klantMail/concept';
import { GmailToegangFout } from '@/lib/souschef/gmail';
import { amsterdamDatum, dagNaam } from '@/lib/souschef/tijd';
import { bewaarMailBestelling, naarBestelVoorstel, vanEigenFormulier } from './bestelling';
import { leesFeiten, leesTekst, vanMij } from './bericht';
import { vindDatums } from './datums';
import type { Gmail } from './gmailApi';
import { antwoordOnderwerp, zonderCitaat } from './tekst';

const MODEL = 'claude-opus-5-5';

/** "maandag 28 december 2026": waar de AI "zaterdag" vanaf telt. */
function dagMetJaar(d: Date): string {
    const dag = amsterdamDatum(d);
    return `${dagNaam(dag, dag)} ${dag.slice(0, 4)}`;
}

export type ConceptUitslag = { ok: true; geenAntwoordNodig?: boolean } | { ok: false; fout: string };

interface MailRij { id: string; gmail_id: string; thread_id: string; van_naam: string | null; van_email: string; onderwerp: string; map: string }

/**
 * `orgId` is de organisatie van wie ingelogd is (of van de koppeling, bij de ochtendronde), nooit een waarde uit de mailrij:
 * met de serversleutel bepaalt die van welke organisatie de klantgegevens in het concept komen.
 */
export async function schrijfMailConcept(svc: SupabaseClient, gmail: Gmail, o: { userId: string; orgId: string; mailId: string; opdracht?: string; nu?: Date }): Promise<ConceptUitslag> {
    const orgId = o.orgId;
    const { data: rij } = await svc.from('mail_berichten').select('id, gmail_id, thread_id, van_naam, van_email, onderwerp, map')
        .eq('id', o.mailId).eq('user_id', o.userId).eq('organization_id', orgId).maybeSingle();
    const mail = rij as MailRij | null;
    if (!mail) return { ok: false, fout: 'Deze mail is niet gevonden.' };

    const [gesprekRuw, { data: s }, context] = await Promise.all([
        gmail.haalGesprek(mail.thread_id),
        svc.from('settings').select('bedrijfsnaam, mail_schrijfstijl, mail_handtekening').eq('organization_id', orgId).maybeSingle(),
        zoekKlantContext(svc, orgId, mail.van_email),
    ]);
    const instellingen = (s ?? {}) as { bedrijfsnaam?: string; mail_schrijfstijl?: string | null; mail_handtekening?: string | null };
    const bedrijfsnaam = instellingen.bedrijfsnaam ?? 'het bedrijf';

    const deMail = gesprekRuw.find((b) => b.id === mail.gmail_id);
    if (!deMail) return { ok: false, fout: 'Deze mail staat niet meer in Gmail.' };
    const tekst = leesTekst(deMail).slice(0, 12_000);
    const eerder = gesprekRuw.filter((b) => b.id !== mail.gmail_id && Number(b.internalDate) < Number(deMail.internalDate)).slice(-6)
        .map((b) => { const f = leesFeiten(b); return { van: vanMij(f) ? bedrijfsnaam : (f.vanNaam ?? f.vanEmail), tekst: zonderCitaat(leesTekst(b)).slice(0, 3000) }; })
        .filter((g) => g.tekst);

    /* Zijn eerdere antwoorden: eerst aan deze afzender, dan in hetzelfde mapje. Tekst live uit Gmail. Wat zijn site verstuurde (van_mij is dan onwaar) is niet zijn schrijfstijl. */
    const { data: aanAfzender } = await svc.from('mail_berichten').select('gmail_id, onderwerp, thread_id')
        .eq('user_id', o.userId).eq('map', 'verstuurd').eq('van_mij', true).ilike('aan', `%${mail.van_email.replace(/[%_]/g, '')}%`).neq('thread_id', mail.thread_id)
        .order('ontvangen_at', { ascending: false }).limit(3);
    let bronnen = aanAfzender ?? [];
    if (bronnen.length < 3) {
        const { data: zelfdeMap } = await svc.from('mail_berichten').select('thread_id').eq('user_id', o.userId).eq('map', mail.map).neq('thread_id', mail.thread_id)
            .order('ontvangen_at', { ascending: false }).limit(60);
        const threads = [...new Set((zelfdeMap ?? []).map((r) => r.thread_id as string))];
        if (threads.length) {
            const { data: meer } = await svc.from('mail_berichten').select('gmail_id, onderwerp, thread_id').eq('user_id', o.userId).eq('map', 'verstuurd').eq('van_mij', true).in('thread_id', threads)
                .order('ontvangen_at', { ascending: false }).limit(3);
            bronnen = [...bronnen, ...(meer ?? []).filter((m) => !bronnen.some((b) => b.gmail_id === m.gmail_id))].slice(0, 3);
        }
    }
    const voorbeelden = (await Promise.all(bronnen.map(async (b) => {
        const vol = await gmail.haalVol(b.gmail_id as string);
        return vol ? { onderwerp: String(b.onderwerp ?? ''), tekst: zonderCitaat(leesTekst(vol)).slice(0, 2000) } : null;
    }))).filter((v): v is { onderwerp: string; tekst: string } => !!v && v.tekst.length > 20);

    /* Agenda: alleen een feit per datum die in de mail staat. */
    const datums = vindDatums(`${mail.onderwerp}\n${tekst}`, o.nu ?? new Date());
    let agenda: { datum: string; vrij: boolean; events: string[] }[] = [];
    if (datums.length) {
        const { data: events, error } = await svc.from('events').select('name, date').eq('organization_id', orgId).in('date', datums);
        if (!error) agenda = datums.map((d) => { const op = (events ?? []).filter((e) => e.date === d).map((e) => String(e.name ?? 'event')); return { datum: d, vrij: op.length === 0, events: op }; });
    }

    /* Bestelt de klant iets? Niet als Mathijs zelf een aanwijzing geeft (dan is de mail al gelezen) en niet bij het eigen formulier. */
    const ontvangen = Number(deMail.internalDate);
    const leesBestelling = o.opdracht || vanEigenFormulier(mail.onderwerp) ? undefined : { ontvangen: dagMetJaar(new Date(ontvangen)) };

    const r = await schrijfConcept({
        orgId, bedrijfsnaam, schrijfstijl: instellingen.mail_schrijfstijl ?? null,
        vanNaam: mail.van_naam, vanEmail: mail.van_email, onderwerp: mail.onderwerp, tekst, gegevens: context.gegevens,
        gesprek: eerder, voorbeelden, agenda, opdracht: o.opdracht, leesBestelling,
    });
    if ('fout' in r) return { ok: false, fout: r.fout };

    let alErin = '';
    if (leesBestelling && r.concept.soort === 'klant') {
        const voorstel = naarBestelVoorstel(r.concept.bestelling, { vanNaam: mail.van_naam, vanEmail: mail.van_email });
        try {
            const uit = voorstel && await bewaarMailBestelling(svc, { orgId, userId: o.userId, threadId: mail.thread_id, voorstel, mail: { id: mail.id, van: mail.van_naam ?? mail.van_email, onderwerp: mail.onderwerp, ontvangen } });
            if (uit === 'al_verwerkt') alErin = 'De bestelling uit dit gesprek is al verwerkt. Kijk of die nog klopt met deze mail.';
        } catch (e) {
            /* Het concept is er al: dat gaat gewoon door. In het concept staat dan dat de bestelling zelf ingevoerd moet worden. */
            console.error('[mail/bestelling]', e instanceof Error ? e.message : e);
            alErin = 'Hier staat een bestelling in, maar die kon niet in de planning gezet worden. Voer hem zelf in.';
        }
    }
    if (!r.concept.antwoord_nodig && !o.opdracht) return { ok: true, geenAntwoordNodig: true };

    const handtekening = instellingen.mail_handtekening?.trim();
    const nu = new Date().toISOString();
    await svc.from('mail_concepten').update({ status: 'weg', updated_at: nu }).eq('mail_id', mail.id).eq('user_id', o.userId).eq('status', 'klaar');
    const { error } = await svc.from('mail_concepten').insert({
        mail_id: mail.id, user_id: o.userId, model: MODEL,
        onderwerp: antwoordOnderwerp(mail.onderwerp),
        tekst: handtekening ? `${r.concept.tekst.trim()}\n\n${handtekening}` : r.concept.tekst.trim(),
        vragen: [alErin, r.concept.vragen].filter(Boolean).join('\n'), steunt_op: r.concept.steunt_op ?? '',
    });
    if (error) return { ok: false, fout: error.message };
    return { ok: true };
}

/** Concepten voor open mail in Aanvragen, Offertes en Vragen die er nog geen hebben. */
export async function schrijfOntbrekendeConcepten(svc: SupabaseClient, gmail: Gmail, o: { userId: string; orgId: string; max: number }): Promise<{ geschreven: number; mislukt: number }> {
    const { data: open } = await svc.from('mail_berichten').select('id, mail_concepten(id)')
        .eq('user_id', o.userId).eq('organization_id', o.orgId).eq('status', 'open').in('map', ['aanvragen', 'offertes', 'vragen'])
        .order('ontvangen_at', { ascending: false }).limit(60);
    const zonder = (open ?? []).filter((m) => !(m.mail_concepten as unknown[] | null)?.length).slice(0, o.max);
    let geschreven = 0, mislukt = 0;
    for (const m of zonder) {
        try {
            const r = await schrijfMailConcept(svc, gmail, { userId: o.userId, orgId: o.orgId, mailId: m.id as string });
            if (r.ok && !r.geenAntwoordNodig) geschreven++;
            else if (!r.ok) mislukt++;
            /* Geen antwoord nodig: een leeg concept met status weg, zodat we het niet elke keer opnieuw vragen. */
            if (r.ok && r.geenAntwoordNodig) await svc.from('mail_concepten').insert({ mail_id: m.id, user_id: o.userId, status: 'weg', model: MODEL, vragen: 'Geen antwoord nodig volgens de AI' });
        } catch (e) {
            if (e instanceof GmailToegangFout) throw e; // verlopen koppeling: stoppen, niet doorploeteren
            mislukt++;
            console.error('[mail/concept]', e instanceof Error ? e.message : e);
        }
    }
    return { geschreven, mislukt };
}
