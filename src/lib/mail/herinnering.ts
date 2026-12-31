/**
 * Betalingsherinneringen uit de mail. Ze staan altijd bovenaan, los van welke stand van het kantoor dan ook: een aanmaning
 * wacht niet tot de proef voorbij is. Alleen lezen. Weg gaat hij pas als Mathijs de mail zelf afhandelt.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { formatEur } from '@/lib/format';

export interface HerinneringMail { id: string; van_naam: string | null; van_email: string | null; onderwerp: string | null; stukje: string | null; ontvangen_at: string; heeft_bijlage: boolean | null; factuur_bedrag_cents: number | null }
export interface Herinnering { /** De nieuwste mail; die gaat open bij een tik. */ mailId: string; van: string; aantal: number; titel: string; /** Bedrag en datum, of waar het bedrag staat. */ onder: string }

/** Een factuur, ook "energiefactuur" of "factuurnummer", maar niet het factuuradres of de factuurgegevens. */
const FACTUUR = String.raw`\b\w*factu(?:ur(?!adres|gegevens|instelling|sjabloon|programma)|ren|rat)\w*`;
/** Ook "energierekening", maar niet de bankrekening, de jaarrekening of een berekening. */
const REKENING = String.raw`\b(?:energie|stroom|gas|water|telefoon|internet|huur)?rekening(?:en)?\b`;
/** Hier valt altijd iets te betalen, wat er verder ook in de regel staat. */
const DUIDELIJK = new RegExp([
    String.raw`\b(?:betalings|betaal|factuur)herinnering|\bherinnerings?(?:factu|nota)`,
    String.raw`\baanmaning|\bsommatie\b|\bingebrekestelling\b|\b(?:betalings|betaal|huur|premie)achterstand`,
    String.raw`\bachterstallige?\b(?!\s+(?:onderhoud|vakantie|verlof|administratie|uren|werk|taken|was|mails?))`,
    String.raw`\bopenstaande?\s+(?:\w*factu|\w*(?<!be)rekening|nota|betaling|vordering|posten|post(?!\s+bij\s+post\s?nl\b)|bedrag|saldo)|\bonbetaalde?\s+(?:\w*factu|\w*(?<!be)rekening|nota)`,
    String.raw`(?:${FACTUUR}|${REKENING}|\b(?:nota|betaling(?:en)?|bedrag|saldo)\b).*(?<!\b(?:we|wij)\s+zijn\s+)\bnog\s+(?:(?:steeds|altijd)\s+)?open\b`,
    /* "Er staat nog een factuur open", maar niet "er staat nog een factuur klaar, open hem hier". */
    String.raw`\bsta(?:at|an)\s+(?:er\s+)?nog\b.{0,60}(?:${FACTUUR}|${REKENING}|\b(?:nota|betaling(?:en)?|bedrag|saldo)\b)(?:[^,:;!?.(–—-]|[,.]\d|\w-\w){0,80}\bopen\b`,
    /* Alleen als het direct over de betaling gaat, niet "herinnering: korting bij betaling met iDEAL". */
    String.raw`\bherinnering(?:en)?\b[\s:–—-]*(?:(?:voor|van|over|aan|inzake|de|uw|je|jouw|eerste|laatste)\s+)*betaling(?:en)?\b(?!\s+(?:is\s+)?(?:ontvangen|gelukt|verwerkt))`,
    String.raw`\b(?:betalings|betaal)termijn(?:en)?\b.*\b(?:verstreken|verlopen|overschreden)\b|\b(?:verstreken|verlopen|overschreden)\s+(?:betalings|betaal)termijn|${FACTUUR}.*\bverstreken\b|\bverstreken\b.*${FACTUUR}`,
    String.raw`\bdreig\w*\b.*\bincasso|\bincasso\b.*\bdreig`,
    String.raw`\bniet\s+(?:volledig\s+)?(?:betaald|voldaan)\b|\bbetaling(?:en)?\b.*\bniet\s+(?:mogen\s+)?ontvangen\b|\bniet\s+(?:mogen\s+)?ontvangen\b.*\bbetaling|\bgeen\s+betaling\b.*\bontvangen\b`,
    String.raw`(?:${FACTUUR}|\bnota\b)[^:]*\b(?:verlopen|(?<!\bte\s)vervallen)\b|\b(?:verlopen|vervallen):?\s+(?:${FACTUUR}|nota\b)`,
    String.raw`\b(?:incasso\w*|betaling(?:en)?|afschrijving)\b.*\b(?:mislukt|niet\s+gelukt|geweigerd|gestorneerd)\b|\bmislukte\s+(?:\w+\s+)?(?:incasso|betaling|afschrijving)`,
    String.raw`\bpayment\s+reminder\b|\boverdue\b|\bpast\s+due\b|\b(?:payment|invoice|amount|balance)s?\b.*\bdue\b|\bpayment\s+(?:failed|declined)\b|\bfailed\s+payment`,
    String.raw`\b(?:unpaid|outstanding)\s+(?:invoice|bill|balance|amount|payment)|\binvoice\w*\b.*\b(?:unpaid|outstanding)\b`,
    String.raw`\bmahnung|\bzahlungserinnerung|\boffene[nr]?\s+(?:rechnung|posten|betrag)`,
].join('|'), 'i');
/** Een bericht dat onze eigen herinnering verstuurd is, of uitleg hoe je er een verstuurt. */
const NIET_AAN_ONS = /^\s*(?:je|jouw|uw)\s+betalingsherinnering\s+is\s+ver(?:zonden|stuurd)\b|^\s*(?:zo|hoe)\s+(?:(?:je|jij|u|ik)\b.*\b)?(?:ver)?stu(?:ur|ren)/i;
const HERINNERING_FACTUUR = new RegExp(String.raw`\bherinnering(?:en)?\b.*(?:${FACTUUR}|\bnota\b)|(?:${FACTUUR}|\bnota\b).*\bherinnering\b|\breminder\b.*\binvoice|\binvoice\w*\b.*\breminder\b`, 'i');
/** De factuur is er, meer niet. Dat geldt niet als het de zoveelste herinnering is, als er een nummer bij staat of als er om geld gevraagd wordt: liever één keer te veel dan een aanmaning gemist. */
const STAAT_KLAAR = /\b(?:staat|staan|is|zijn)\s+(?:nu\s+|weer\s+)?(?:klaar|beschikbaar)\b|\b(?:is|are)\s+(?:now\s+)?(?:ready|available)\b/i;
const TOCH_MANEN = /\d|\b(?:eerste|tweede|derde|vierde|laatste|first|second|third|final|last)\b|beta+l|\bvold(?:oe|aan)|\bovermaken\b|\bpay/i;
const HERINNERING_REKENING = new RegExp(String.raw`\bherinnering(?:en)?\b.*${REKENING}|${REKENING}.*\bherinnering\b`, 'i');
/** Het woord rekening zonder dat er iets te betalen valt. Geldt alleen voor "herinnering ... rekening", en niet als er toch om geld gevraagd wordt. */
const GEEN_REKENING = /\bhou(?:d|dt|den)?\b.*\brekening\b|\brekening\s+(?:houd|mee\b)|\b(?:bevestig|vul|activeer|controleer|koppel|verifieer|wijzig|open(?!\s+rekening))\b.*\brekening\b/i;
const TOCH_GELD = /aanmaning|sommatie|betalingsherinnering|openstaand|onbetaald|achterstand|\bbeta(?:al|len)\b|\bvoldoen\b|\b(?:tweede|derde|vierde|laatste|\d+(?:e|de|ste))\s+herinnering\b/i;
/** Wie met incassokosten of een incassobureau komt wil geld zien, tenzij hij het verkoopt. Een incassomachtiging en een automatische incasso zijn gewoon. */
const INCASSO = /\bincasso(?:kosten|bureau|traject|procedure|maatregel(?:en)?)\b/i;
const INCASSO_TE_KOOP = /\b(?:geen|zonder|lagere?)\s+(?:\w+\s+)?incasso|\b(?:bespa\w+|verlaag|gratis|korting|tips|software|webinar|whitepaper|uitbested\w+|vergelijk\w*)\b|\bnodig\s*\?|^\s*(?:wat|hoe|zo|waarom|wanneer)\b/i;
/** Hiermee zoekt de database in de mappen met honderden mails. Elke vorm hierboven heeft er minstens één; de test bewaakt dat, en dat elk woord nodig is. */
export const ZOEKWOORDEN = ['herinnering', 'aanmaning', 'sommatie', 'ingebreke', 'achterstand', 'achterstallig', 'openstaand', 'onbetaald', 'nog open', 'nog steeds', 'staat nog', 'staan nog', 'incasso', 'termijn', 'verstreken', 'niet betaald', 'niet voldaan', 'niet volledig', 'niet ontvangen', 'niet mogen ontvangen', 'geen betaling',
    'verlopen', 'vervallen', 'mislukt', 'niet gelukt', 'geweigerd', 'gestorneerd', 'reminder', 'overdue', ' due', 'payment failed', 'failed payment', 'payment declined', 'unpaid', 'outstanding', 'mahnung', 'zahlungserinnerung', 'offene'];
/** Een antwoord op onze eigen herinnering (zie emailHelper: "Betalingsherinnering — Factuur 12 — ..."). Alleen met dat lange streepje, en niet doorgestuurd: een leverancier schrijft het bijna net zo. */
const OP_DIE_VAN_ONS = /^(?:(?:re|antw?|aw|sv)\s*:\s*)+betalingsherinnering\s+—\s+factuur\b/i;
/** Een automatisch antwoord of een mail die niet aankwam. */
const AUTOMATISCH = /^\s*(?:automati(?:sch(?:e)?|c)\s+(?:antwoord|reply|response)|auto[-\s]?reply|out\s+of\s+(?:the\s+)?office|afwezig|onbestelbaar|niet\s+(?:bezorgd|afgeleverd)|undeliver|mail\s+delivery|delivery\s+(?:status|has|fail)|returned\s+mail|failure\s+notice)/i;
const POSTBODE = /^(?:mailer-daemon|postmaster)@/i;
const MISSCHIEN = /\bherinnering(?:en)?\b|\breminder\b/i;
/** "Herinnering, klantnummer 12": dan zegt het begin van de mail of het om geld gaat. */
const OM_GELD = /\bopenstaand|\bniet\s+\(?(?:volledig\)?\s+)?(?:betaald|voldaan)\b|\bgeen\s+(?:\w+\s+)?betaling\b.*\bontvangen\b|\b(?:bedrag|betaling)\b(?:(?!\.\s).){0,80}\bniet\s+(?:mogen\s+|volledig\s+)?ontvangen\b|\bbetalingstermijn|\bvervallen\s+factu|\b(?:outstanding|unpaid|overdue)\b|\bpayment\b.*\bdue\b/i;
/** Dit zegt een leverancier over zijn geld, maar ook iemand over een afspraak of een inschrijving. */
const NOG_OPEN = /\bsta(?:at|an)\s+(?:er\s+)?nog\b.{0,40}\bopen\b|\bnog\s+niet\s+(?:mogen\s+|volledig\s+)?ontvangen\b/i;
const GELD = /€|\beuro?\b|\bbetaling|\bbedrag|factu(?:ur|ren)|\brekening(?:en)?\b|\bnota\b/i;
const AFSPRAAK = /afspra(?:ak|ken)|reservering|inschrijv|aanmeld|uitnodiging|webinar|training|cursus|vergadering|vacature|enqu[eê]te|\bplek/i;

export function isHerinnering(m: Pick<HerinneringMail, 'onderwerp' | 'stukje'> & { van_email?: string | null }): boolean {
    const o = m.onderwerp ?? '', t = m.stukje ?? '';
    if (OP_DIE_VAN_ONS.test(o) || AUTOMATISCH.test(o) || POSTBODE.test(m.van_email ?? '') || NIET_AAN_ONS.test(o)) return false;
    if (DUIDELIJK.test(o) || (INCASSO.test(o) && (!INCASSO_TE_KOOP.test(o) || TOCH_GELD.test(o))) || (HERINNERING_FACTUUR.test(o) && (!STAAT_KLAAR.test(o) || TOCH_MANEN.test(o))) || (HERINNERING_REKENING.test(o) && (!GEEN_REKENING.test(o) || TOCH_GELD.test(o)))) return true;
    return MISSCHIEN.test(o) && (OM_GELD.test(t) || (NOG_OPEN.test(t) && (GELD.test(t) || !AFSPRAAK.test(`${o} ${t}`))));
}

const dag = (iso: string) => new Date(iso).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', timeZone: 'Europe/Amsterdam' });
/** Nooit een bedrag raden: is het niet gelezen, dan staat er waar hij moet kijken. Hier is alleen het begin van de mail bekend, dus nooit zeggen dat er niets in staat. */
function bedrag(m: HerinneringMail): string {
    if (m.factuur_bedrag_cents) return formatEur(m.factuur_bedrag_cents / 100);
    if (/€\s?\d|\beuro?\s?\d|\d\s?(?:€|euro?\b)/i.test(m.stukje ?? '')) return 'het bedrag staat in de mail';
    return m.heeft_bijlage ? 'kijk in de mail of de bijlage voor het bedrag' : 'kijk in de mail voor het bedrag';
}

/** Voor een paar mails samen, in één lopende zin. Is er één bedrag niet gelezen, dan staat erbij waar hij de rest vindt. */
function bedragen(lijst: readonly HerinneringMail[]): string {
    const alle = [...new Set(lijst.map(bedrag))];
    if (alle.length === 1) return alle[0];
    const gelezen = [...new Set(lijst.filter((m) => m.factuur_bedrag_cents).map(bedrag))], rest = lijst.filter((m) => !m.factuur_bedrag_cents);
    const waar = `in de mail${rest.some((m) => m.heeft_bijlage) ? ' of de bijlage' : ''}`;
    const samen = gelezen.length > 1 ? `${gelezen.slice(0, -1).join(', ')} en ${gelezen.at(-1)}` : gelezen[0];
    return !samen ? `kijk ${waar} voor de bedragen` : rest.length ? `${samen}, kijk ${waar} voor de rest` : samen;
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
        const wat = bedragen(lijst);
        return {
            mailId: lijst[0].id, van, aantal: lijst.length,
            titel: lijst.length === 1 ? `Betalingsherinnering van ${van}` : `${lijst.length} betalingsherinneringen van ${van}`,
            onder: `${wat.charAt(0).toUpperCase()}${wat.slice(1)} · ${lijst.length === 1 ? '' : 'laatste mail '}${dag(lijst[0].ontvangen_at)}`,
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
        vraag(['overig', 'aanvragen', 'offertes']).or(ZOEKWOORDEN.map((w) => `onderwerp.ilike.%${w}%`).join(',')).order('ontvangen_at', { ascending: false }).limit(1000),
    ]);
    const fout = post.error ?? overig.error;
    if (fout) throw new Error(`herinneringen lezen: ${fout.message}`);
    return herinneringen([...(post.data ?? []), ...(overig.data ?? [])] as HerinneringMail[]);
}
