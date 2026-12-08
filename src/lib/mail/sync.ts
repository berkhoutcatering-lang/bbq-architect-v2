// Bijhouden met Gmail, het pure deel: wat komt open binnen, wat is al gedaan, wat verandert er.
import { vanMij, type MailFeiten } from './bericht';
import type { Map } from './sorteer';

const DAG = 86_400_000;

/**
 * Eerste keer ophalen (keuze 1): geen berg achterstand.
 * Open: alles van de laatste 3 dagen; onbeantwoorde aanvragen/offertes/vragen en facturen van de laatste 14 dagen.
 * De rest staat als "van vóór de start" in zijn mapje.
 */
export function beginStatus(f: Pick<MailFeiten, 'ontvangen'>, map: Map, o: { nu: Date; antwoordVanMijInGesprek: boolean }): 'open' | 'afgehandeld' {
    if (map === 'verstuurd') return 'afgehandeld';
    const leeftijd = o.nu.getTime() - f.ontvangen.getTime();
    if (leeftijd <= 3 * DAG) return 'open';
    if (leeftijd > 14 * DAG) return 'afgehandeld';
    if (map === 'facturen') return 'open';
    if ((map === 'aanvragen' || map === 'offertes' || map === 'vragen') && !o.antwoordVanMijInGesprek) return 'open';
    return 'afgehandeld';
}

/** `historieId`: het punt in de geschiedenis van Gmail waar de melding bij hoort. Daarmee kan een ronde halverwege onthouden waar hij was. */
export type HistorieGebeurtenis =
    | { soort: 'nieuw'; gmailId: string; threadId: string; labels: string[]; historieId?: string }
    | { soort: 'label_weg'; gmailId: string; labels: string[]; historieId?: string };

export interface Bestaand {
    id: string; gmailId: string; threadId: string; messageId: string | null; status: string; vanMij: boolean;
    /** Wanneer het bericht binnenkwam of wegging (ms). Nodig om te zien of hij al antwoordde op een mail die later wordt opgehaald. */
    ontvangen?: number;
}

export interface SyncPlan {
    /** Nieuwe berichten, ontdubbeld op gmailId en Message-ID. */
    toevoegen: MailFeiten[];
    /** Open mails die in Gmail zelf zijn afgehandeld (zelf geantwoord of gearchiveerd). */
    afhandelenGmail: string[];
    /** Nieuwe berichten (gmailId) waarop hij in dezelfde ronde al antwoordde: die komen niet als wachtend binnen. */
    alBeantwoord: string[];
}

/**
 * Een zoektreffer die we nog niet kennen en die nieuwe mail is: in de inbox of zelf verstuurd, na de laatste ophaalronde.
 * Die mag niet als "van vóór de start" worden weggezet; de ophaalronde moet hem nog zien. Nieuwe mail moet nog gesorteerd
 * worden, en zijn eigen antwoord sluit de vraag in dat gesprek: slaat het zoeken hem zelf op, dan blijft die vraag wachten.
 */
export function isNogNietOpgehaald(f: Pick<MailFeiten, 'labels' | 'ontvangen'>, laatstOpgehaald: Date | null): boolean {
    if (!f.labels.includes('INBOX') && !f.labels.includes('SENT')) return false;
    return !laatstOpgehaald || f.ontvangen.getTime() > laatstOpgehaald.getTime();
}

/**
 * `nogInInbox`: berichten die nu (weer) in de inbox staan. De historie onthoudt ook oude "uit de inbox"-meldingen,
 * bijvoorbeeld van een afhandeling die hij daarna ongedaan maakte; die mogen de mail niet opnieuw sluiten.
 */
export function planSync(gebeurtenissen: HistorieGebeurtenis[], bestaand: Bestaand[], feiten: ReadonlyMap<string, MailFeiten>, o: { nogInInbox?: ReadonlySet<string> } = {}): SyncPlan {
    const gezienId = new Set(bestaand.map((b) => b.gmailId));
    const gezienMsg = new Set(bestaand.map((b) => b.messageId).filter((x): x is string => !!x));
    const toevoegen: MailFeiten[] = [];
    const afhandelen = new Set<string>();
    const open = (filter: (b: Bestaand) => boolean) => bestaand.filter((b) => b.status === 'open' && filter(b)).map((b) => b.id);
    /* Ook "bezig": een mail die bleef hangen tijdens het versturen is klaar zodra zijn antwoord in het gesprek staat. */
    const wachtend = (filter: (b: Bestaand) => boolean) => bestaand.filter((b) => (b.status === 'open' || b.status === 'bezig') && filter(b)).map((b) => b.id);
    /** Zijn laatste eigen bericht per gesprek, in deze ronde. */
    const laatstVanMij = new Map<string, number>();

    for (const g of gebeurtenissen) {
        if (g.soort === 'label_weg') {
            if (g.labels.includes('INBOX') && !o.nogInInbox?.has(g.gmailId)) open((b) => b.gmailId === g.gmailId).forEach((id) => afhandelen.add(id));
            continue;
        }
        const f = feiten.get(g.gmailId);
        if (!f) continue; // al weer weg in Gmail
        if (vanMij(f)) {
            wachtend((b) => b.threadId === f.threadId && !b.vanMij).forEach((id) => afhandelen.add(id));
            laatstVanMij.set(f.threadId, Math.max(laatstVanMij.get(f.threadId) ?? 0, f.ontvangen.getTime()));
        }
        if (gezienId.has(f.gmailId) || (f.messageId && gezienMsg.has(f.messageId))) continue;
        gezienId.add(f.gmailId);
        if (f.messageId) gezienMsg.add(f.messageId);
        toevoegen.push(f);
    }
    const alBeantwoord = toevoegen.filter((f) => !vanMij(f) && (laatstVanMij.get(f.threadId) ?? 0) > f.ontvangen.getTime()).map((f) => f.gmailId);
    return { toevoegen, afhandelenGmail: [...afhandelen], alBeantwoord };
}
