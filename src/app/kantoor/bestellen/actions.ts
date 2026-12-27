/**
 * De knoppen van de kamer Bestellen: gegevens van een leverancier invullen, een
 * bestelling klaarzetten en bijhouden of hij besteld of binnen is. Er gaat hier
 * niets naar buiten: Mathijs verstuurt een bestelling altijd zelf, en de
 * voorraad verandert hier nooit.
 *
 * Huisregels: Zod op alle invoer, opnieuw kijken wie er is ingelogd, en de
 * organisatie komt nooit uit de browser.
 */
'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import type { SupabaseClient } from '@supabase/supabase-js';
import { toonbankLid } from '@/app/verkoop/toonbank/_lib/lid';
import { leesBesteltijd, schrijfBesteltijd } from '@/lib/kantoor/bestellen/besteltijd';
import { vindAdressen, zoekwoorden, type GevondenAdres, type MailRij } from '@/lib/kantoor/bestellen/gegevens';
import { BestelFout, MisschienGemaildFout, beginMail, haalKlaarWeg, naMail, stopMail, zetBesteld, zetBinnen, zetKlaar, zetLevering, zetTochNiet, type NaMail } from '@/lib/kantoor/bestellen/klaarzetten';

type ActionResult<T> = { data: T } | { error: string; /** Eerst vragen: "Toch versturen?" */ misschienWeg?: true };
type Ok = ActionResult<{ ok: true }>;

const Leverancier = z.number().int().positive();
const Order = z.object({ id: z.string().uuid() });
const NIET_INGELOGD = { error: 'Je bent niet ingelogd.' };
const ONLEESBAAR = { error: 'Dit kon niet gelezen worden. Ververs de pagina.' };

function meld(waar: string, e: unknown): { error: string; misschienWeg?: true } {
    if (e instanceof MisschienGemaildFout) return { error: e.message, misschienWeg: true };
    if (e instanceof BestelFout) return { error: e.message };
    console.error(`[bestellen] ${waar}:`, e instanceof Error ? e.message : e);
    return { error: 'Dat lukte niet. Probeer het zo nog eens.' };
}

/** Inloggen nakijken, uitvoeren, en een fout in gewone woorden teruggeven. */
async function doe<T>(waar: string, werk: (sb: SupabaseClient, orgId: string, userId: string) => Promise<T>, ververs = true): Promise<ActionResult<T>> {
    const { supabase, orgId, user } = await toonbankLid();
    if (!orgId || !user) return NIET_INGELOGD;
    try {
        const data = await werk(supabase, orgId, user.id);
        if (ververs) for (const pad of ['/inkoop', '/winkel/bestellijst', '/kantoor']) revalidatePath(pad);
        return { data };
    } catch (e) { return meld(waar, e); }
}

/* ── Gegevens van een leverancier ──────────────────────────────────────── */

const Leeg = (max: number) => z.string().trim().max(max).nullable().transform((t) => t || null);
const Gegevens = z.object({
    leverancierId: Leverancier,
    email: Leeg(200).pipe(z.string().toLowerCase().email('Dit e-mailadres klopt niet').nullable()),
    telefoon: Leeg(50),
    dagen: z.array(z.number().int().min(1).max(7)).max(7),
    tijd: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Vul een tijd in als uu:mm').nullable(),
    levertijd: z.number().int('Vul hele dagen in').min(0, 'De levertijd kan niet onder nul').max(60, 'Vul hooguit 60 dagen in').nullable(),
}).refine((g) => g.dagen.length > 0 || g.tijd === null, 'Kies ook op welke dag je bestelt');

/** E-mailadres, telefoon, besteldagen en levertijd. Leeg gelaten blijft onbekend; er wordt niets ingevuld. */
export async function zetLeverancierBestelgegevens(input: unknown): Promise<Ok> {
    const p = Gegevens.safeParse(input);
    if (p.success === false) return { error: p.error.issues[0]?.message ?? ONLEESBAAR.error };
    const { leverancierId, email, telefoon, dagen, tijd, levertijd } = p.data;
    return doe('gegevens bewaren', async (sb, orgId) => {
        const { data: l, error } = await sb.from('leveranciers').select('order_cutoff').eq('id', leverancierId).eq('organization_id', orgId).maybeSingle();
        if (error) throw error;
        if (!l) throw new BestelFout('Deze leverancier bestaat niet meer.');
        /* Staat er een eigen tekst die wij niet kunnen lezen, dan niet stil wissen. */
        const eigenTekst = !dagen.length && l.order_cutoff && !leesBesteltijd(l.order_cutoff as string);
        const { data, error: mis } = await sb.from('leveranciers')
            .update({ email, tel: telefoon, lead_time_days: levertijd, ...(eigenTekst ? {} : { order_cutoff: schrijfBesteltijd({ dagen, tijd }) }) })
            .eq('id', leverancierId).eq('organization_id', orgId).select('id');
        if (mis) throw mis;
        if (!data?.length) throw new BestelFout('Deze leverancier bestaat niet meer.');
        return { ok: true as const };
    });
}

/** E-mailadressen uit je eigen mail, met de vindplaats. Alleen zoeken: er wordt niets bewaard. */
export async function zoekBestelgegevens(input: unknown): Promise<ActionResult<{ adressen: GevondenAdres[] }>> {
    const p = z.object({ leverancierId: Leverancier }).safeParse(input);
    if (!p.success) return ONLEESBAAR;
    return doe('adres zoeken', async (sb, orgId, userId) => {
        const { data: l, error } = await sb.from('leveranciers').select('naam').eq('id', p.data.leverancierId).eq('organization_id', orgId).maybeSingle();
        if (error) throw error;
        if (!l) throw new BestelFout('Deze leverancier bestaat niet meer.');
        const [woord] = zoekwoorden(l.naam as string);
        if (!woord) return { adressen: [] };
        /* `woord` is alleen a-z en 0-9, dus veilig in het filter. Mail is persoonlijk: alleen die van wie er is ingelogd. */
        const { data, error: mis } = await sb.from('mail_berichten').select('van_naam, van_email, aan, onderwerp, ontvangen_at, van_mij')
            .eq('user_id', userId).eq('organization_id', orgId).or(['van_naam', 'van_email', 'aan'].map((k) => `${k}.ilike.%${woord}%`).join(','))
            .order('ontvangen_at', { ascending: false }).limit(300);
        if (mis) throw mis;
        return { adressen: vindAdressen(l.naam as string, (data ?? []) as MailRij[]) };
    }, false);
}

/* ── Klaarzetten, besteld en binnen ────────────────────────────────────── */

/** Zet het voorstel van nu klaar. Hij blijft een concept tot jij hem verstuurd hebt. */
export async function zetBestellingKlaar(input: unknown): Promise<ActionResult<{ id: string; regels: number }>> {
    const p = z.object({ leverancierId: Leverancier, plek: z.enum(['keuken', 'winkel']) }).safeParse(input);
    if (!p.success) return ONLEESBAAR;
    return doe('klaarzetten', (sb, orgId) => zetKlaar(sb, orgId, p.data.leverancierId, p.data.plek));
}

export async function haalBestellingWeg(input: unknown): Promise<Ok> {
    const p = Order.safeParse(input);
    return p.success ? doe('weghalen', async (sb, orgId) => { await haalKlaarWeg(sb, orgId, p.data.id); return { ok: true as const }; }) : ONLEESBAAR;
}

/**
 * De bestelling is weg: gebeld of zelf ingetikt. `versie` is wat jij op je
 * scherm had; is hij intussen opnieuw klaargezet, dan gaat dit niet door.
 */
export async function bestellingIsBesteld(input: unknown): Promise<Ok> {
    const p = Order.extend({ versie: z.string().max(40).optional() }).safeParse(input);
    return p.success ? doe('besteld', async (sb, orgId) => { await zetBesteld(sb, orgId, p.data.id, null, p.data.versie); return { ok: true as const }; }) : ONLEESBAAR;
}

/* Voor de mailbox zonder Gmail: daar gaat de mail via een andere weg, dus vragen we het ervoor en erna. */

/** Mag deze bestelling nu gemaild worden? Staat hij niet meer zo klaar, dan niet. */
export async function bestellingMailen(input: unknown): Promise<ActionResult<{ versie: string }>> {
    const p = Order.extend({ versie: z.string().min(1).max(40), toch: z.boolean().optional() }).safeParse(input);
    return p.success ? doe('mailen', async (sb, orgId) => ({ versie: await beginMail(sb, orgId, p.data.id, p.data.versie, p.data.toch) })) : ONLEESBAAR;
}

/** Het mailen is klaar. `weg` = hij is echt verstuurd; anders staat de bestelling weer klaar, met `misschienWeg` als dat niet zeker is. */
export async function bestellingGemaild(input: unknown): Promise<ActionResult<{ versie: string; bestelling: NaMail | null }>> {
    const p = Order.extend({ versie: z.string().min(1).max(40), aan: z.string().max(300), weg: z.boolean(), misschienWeg: z.boolean().optional() }).safeParse(input);
    if (!p.success) return ONLEESBAAR;
    const { id, versie, aan, weg, misschienWeg } = p.data;
    return doe('na het mailen', async (sb, orgId) => (weg ? { versie, bestelling: await naMail(sb, orgId, id, versie, aan) } : { versie: await stopMail(sb, orgId, id, versie, misschienWeg), bestelling: null }));
}

export async function tochNietBesteld(input: unknown): Promise<Ok> {
    const p = Order.safeParse(input);
    return p.success ? doe('toch niet', async (sb, orgId) => { await zetTochNiet(sb, orgId, p.data.id); return { ok: true as const }; }) : ONLEESBAAR;
}

/** Hij is al binnen en verwerkt. Alleen de bestelling gaat van de lijst; de voorraad blijft zoals hij is. */
export async function bestellingIsBinnen(input: unknown): Promise<Ok> {
    const p = Order.safeParse(input);
    return p.success ? doe('al binnen', async (sb, orgId) => { await zetBinnen(sb, orgId, p.data.id); return { ok: true as const }; }) : ONLEESBAAR;
}

/** "Is dat deze bestelling?" Een ja zet alleen de bestelling op ontvangen. */
export async function leveringHoortErbij(input: unknown): Promise<Ok> {
    const p = Order.extend({ leveringId: z.string().uuid(), ja: z.boolean() }).safeParse(input);
    return p.success ? doe('levering koppelen', async (sb, orgId) => { await zetLevering(sb, orgId, p.data.id, p.data.leveringId, p.data.ja); return { ok: true as const }; }) : ONLEESBAAR;
}
