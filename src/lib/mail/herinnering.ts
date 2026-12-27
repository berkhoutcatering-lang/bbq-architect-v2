/**
 * Betalingsherinneringen uit de mail. Ze staan altijd bovenaan, los van welke stand van het kantoor dan ook: een aanmaning
 * wacht niet tot de proef voorbij is. Alleen lezen. Weg gaat hij pas als Mathijs de mail zelf afhandelt.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { formatEur } from '@/lib/format';

export interface HerinneringMail { id: string; van_naam: string | null; van_email: string | null; onderwerp: string | null; stukje: string | null; ontvangen_at: string; heeft_bijlage: boolean | null; factuur_bedrag_cents: number | null }
export interface Herinnering { /** De nieuwste mail; die gaat open bij een tik. */ mailId: string; van: string; aantal: number; titel: string; /** Bedrag en datum, of waar het bedrag staat. */ onder: string }

const DUIDELIJK = new RegExp([
    String.raw`\b(?:betalings|betaal|factuur)herinnering|\bherinnerings?(?:factu|nota)`,
    String.raw`\baanmaning|\bsommatie\b|\bingebrekestelling\b|\b(?:betalings|betaal|huur|premie)achterstand`,
    String.raw`\bachterstallige?\b(?!\s+(?:onderhoud|vakantie|verlof|administratie|uren|werk|taken|was|mails?))`,
    String.raw`\bopenstaande?\s+(?:facturen|factuur|rekening|nota|posten|post(?!\s+bij\b)|bedrag|saldo)|\bonbetaalde?\s+(?:factu|rekening|nota)`,
    String.raw`\bherinnering\b.*\b(?:factu|rekening(?:en)?\b|nota\b)|\b(?:factu\w*|rekening(?:en)?|nota)\b.*\bherinnering\b`,
    String.raw`\bfactu\w*\b[^:]*\bverlopen\b|\bincasso\b.*\b(?:mislukt|niet\s+gelukt|geweigerd|gestorneerd)\b`,
    String.raw`\bpayment\s+reminder\b|\boverdue\b|\bpast\s+due\b|\breminder\b.*\binvoice|\binvoice\w*\b.*\breminder\b|\bmahnung\b|\bzahlungserinnerung\b`,
].join('|'), 'i');
/** Het woord rekening zonder dat er iets te betalen valt, of een bericht dat onze eigen herinnering verstuurd is. */
const GEEN_REKENING = /\bhou(?:d|dt|den)?\b.*\brekening\b|\brekening\s+(?:houd|mee\b)|\b(?:bevestig|vul|activeer|controleer|koppel|verifieer|wijzig|open(?!\s+rekening))\b.*\brekening\b|herinnering\s+is\s+ver(?:zonden|stuurd)\b/i;
/** Hiermee zoekt de database in de mappen met honderden mails. Elke vorm hierboven heeft er minstens één. */
const ZOEKWOORDEN = ['herinnering', 'aanmaning', 'sommatie', 'ingebreke', 'achterstand', 'achterstallig', 'openstaand', 'onbetaald', 'verlopen', 'incasso', 'reminder', 'overdue', 'past due', 'mahnung', 'zahlungserinnerung'];
/** Een antwoord op onze eigen herinnering (zie emailHelper: "Betalingsherinnering — Factuur 12 — ..."). Alleen met dat lange streepje, en niet doorgestuurd: een leverancier schrijft het bijna net zo. */
const OP_DIE_VAN_ONS = /^(?:(?:re|antw?|aw|sv)\s*:\s*)+betalingsherinnering\s+—\s+factuur\b/i;
/** Een automatisch antwoord of een mail die niet aankwam. */
const AUTOMATISCH = /^\s*(?:automati(?:sch(?:e)?|c)\s+(?:antwoord|reply|response)|auto[-\s]?reply|out\s+of\s+(?:the\s+)?office|afwezig|onbestelbaar|niet\s+(?:bezorgd|afgeleverd)|undeliver|mail\s+delivery|delivery\s+(?:status|has|fail)|returned\s+mail|failure\s+notice)/i;
const POSTBODE = /^(?:mailer-daemon|postmaster)@/i;
const MISSCHIEN = /\bherinnering\b|\breminder\b/i;
/** "Herinnering, klantnummer 12": dan zegt het begin van de mail of het om geld gaat. */
const OM_GELD = /\bopenstaand|\bnog\s+niet\s+\(?(?:volledig\)?\s+)?(?:betaald|voldaan|ontvangen)|\bbetalingstermijn|\bvervallen\s+factu|\boutstanding\b/i;

export const isHerinnering = (m: Pick<HerinneringMail, 'onderwerp' | 'stukje'> & { van_email?: string | null }): boolean =>
    !OP_DIE_VAN_ONS.test(m.onderwerp ?? '') && !AUTOMATISCH.test(m.onderwerp ?? '') && !POSTBODE.test(m.van_email ?? '') && ((DUIDELIJK.test(m.onderwerp ?? '') && !GEEN_REKENING.test(m.onderwerp ?? '')) || (MISSCHIEN.test(m.onderwerp ?? '') && OM_GELD.test(m.stukje ?? '')));

const dag = (iso: string) => new Date(iso).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', timeZone: 'Europe/Amsterdam' });
/** Nooit een bedrag raden: is het niet gelezen, dan staat er waar hij moet kijken. Hier is alleen het begin van de mail bekend, dus nooit zeggen dat er niets in staat. */
function bedrag(m: HerinneringMail): string {
    if (m.factuur_bedrag_cents) return formatEur(m.factuur_bedrag_cents / 100);
    if (/€\s?\d|\beuro?\s?\d|\d\s?(?:€|euro?\b)/i.test(m.stukje ?? '')) return 'het bedrag staat in de mail';
    return m.heeft_bijlage ? 'kijk in de mail of de bijlage voor het bedrag' : 'kijk in de mail voor het bedrag';
}

/** Eén regel per afzender, de nieuwste eerst. Adres én naam: via een boekhoudpakket mailen veel leveranciers van hetzelfde adres. */
export function herinneringen(mails: readonly HerinneringMail[]): Herinnering[] {
    const per = new Map<string, HerinneringMail[]>();
    for (const m of [...mails].filter(isHerinnering).sort((a, b) => Date.parse(b.ontvangen_at) - Date.parse(a.ontvangen_at))) {
        const wie = [m.van_email, m.van_naam].map((x) => x?.trim().toLowerCase() ?? '').join('|').replace(/^\|$/, m.id);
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
        vraag(['overig', 'aanvragen', 'offertes']).or(ZOEKWOORDEN.map((w) => `onderwerp.ilike.%${w}%`).join(',')).order('ontvangen_at', { ascending: false }).limit(200),
    ]);
    const fout = post.error ?? overig.error;
    if (fout) throw new Error(`herinneringen lezen: ${fout.message}`);
    return herinneringen([...(post.data ?? []), ...(overig.data ?? [])] as HerinneringMail[]);
}
