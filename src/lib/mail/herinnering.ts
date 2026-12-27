/**
 * Betalingsherinneringen uit de mail. Ze staan altijd bovenaan, los van welke stand van het kantoor dan ook: een aanmaning
 * wacht niet tot de proef voorbij is. Alleen lezen. Weg gaat hij pas als Mathijs de mail zelf afhandelt.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { formatEur } from '@/lib/format';

export interface HerinneringMail { id: string; van_naam: string | null; van_email: string | null; onderwerp: string | null; stukje: string | null; ontvangen_at: string; heeft_bijlage: boolean | null; factuur_bedrag_cents: number | null }
export interface Herinnering { /** De nieuwste mail; die gaat open bij een tik. */ mailId: string; van: string; aantal: number; titel: string; /** Bedrag en datum, of waar het bedrag staat. */ onder: string }

const DUIDELIJK = /\b(?:betalings|betaal)herinnering|\baanmaning\b|\bingebrekestelling\b|\bopenstaande?\s+(?:facturen|factuur|posten|post|bedrag|saldo)\b|\bherinnering\b.*\bfactu|\bfactu\w*\b.*\bherinnering\b|\b(?:payment\s+reminder|overdue)\b/i;
const MISSCHIEN = /\bherinnering\b|\breminder\b/i;
/** "Herinnering, klantnummer 12": dan zegt het begin van de mail of het om geld gaat. */
const OM_GELD = /\bopenstaand|\bnog\s+niet\s+\(?(?:volledig\)?\s+)?(?:betaald|voldaan|ontvangen)|\bbetalingstermijn|\bvervallen\s+factu|\boutstanding\b/i;

export const isHerinnering = (m: Pick<HerinneringMail, 'onderwerp' | 'stukje'>): boolean =>
    DUIDELIJK.test(m.onderwerp ?? '') || (MISSCHIEN.test(m.onderwerp ?? '') && OM_GELD.test(m.stukje ?? ''));

const dag = (iso: string) => new Date(iso).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', timeZone: 'Europe/Amsterdam' });
/** Nooit een bedrag raden: is het niet gelezen, dan staat er waar hij moet kijken. */
function bedrag(m: HerinneringMail): string {
    if (m.factuur_bedrag_cents) return formatEur(m.factuur_bedrag_cents / 100);
    if (/€\s?\d|\beuro?\s?\d/i.test(m.stukje ?? '')) return 'het bedrag staat in de mail';
    return m.heeft_bijlage ? 'het bedrag staat alleen in de bijlage' : 'er staat geen bedrag bij';
}

/** Eén regel per afzender, de nieuwste eerst. */
export function herinneringen(mails: readonly HerinneringMail[]): Herinnering[] {
    const per = new Map<string, HerinneringMail[]>();
    for (const m of [...mails].filter(isHerinnering).sort((a, b) => Date.parse(b.ontvangen_at) - Date.parse(a.ontvangen_at))) {
        const wie = (m.van_email ?? m.van_naam ?? m.id).toLowerCase();
        per.set(wie, [...(per.get(wie) ?? []), m]);
    }
    return [...per.values()].map((lijst) => {
        const van = lijst[0].van_naam?.trim() || lijst[0].van_email || 'onbekende afzender';
        const bedragen = [...new Set(lijst.map(bedrag))].join(' en ');
        return {
            mailId: lijst[0].id, van, aantal: lijst.length,
            titel: lijst.length === 1 ? `Betalingsherinnering van ${van}` : `${lijst.length} betalingsherinneringen van ${van}`,
            onder: `${bedragen.charAt(0).toUpperCase()}${bedragen.slice(1)} · ${lijst.length === 1 ? '' : 'laatste mail '}${dag(lijst[0].ontvangen_at)}`,
        };
    });
}

const VELDEN = 'id, van_naam, van_email, onderwerp, stukje, ontvangen_at, heeft_bijlage, factuur_bedrag_cents';
/** Alleen de mail van deze gebruiker, zoals in de mailbox zelf. */
export async function laadHerinneringen(svc: SupabaseClient, orgId: string, userId: string): Promise<Herinnering[]> {
    const vraag = (map: string[]) => svc.from('mail_berichten').select(VELDEN).eq('organization_id', orgId).eq('user_id', userId).eq('van_mij', false)
        .in('status', ['open', 'bezig']).in('map', map);
    const [post, overig] = await Promise.all([
        vraag(['facturen', 'vragen']).order('ontvangen_at', { ascending: false }).limit(1000),
        /* In Overig staan honderden mails: daar alleen op het onderwerp. */
        vraag(['overig', 'aanvragen', 'offertes']).ilike('onderwerp', '%herinnering%').order('ontvangen_at', { ascending: false }).limit(200),
    ]);
    const fout = post.error ?? overig.error;
    if (fout) throw new Error(`herinneringen lezen: ${fout.message}`);
    return herinneringen([...(post.data ?? []), ...(overig.data ?? [])] as HerinneringMail[]);
}
