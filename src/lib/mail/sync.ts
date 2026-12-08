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

export type HistorieGebeurtenis =
    | { soort: 'nieuw'; gmailId: string; threadId: string; labels: string[] }
    | { soort: 'label_weg'; gmailId: string; labels: string[] };

export interface Bestaand { id: string; gmailId: string; threadId: string; messageId: string | null; status: string; vanMij: boolean }

export interface SyncPlan {
    /** Nieuwe berichten, ontdubbeld op gmailId en Message-ID. */
    toevoegen: MailFeiten[];
    /** Open mails die in Gmail zelf zijn afgehandeld (zelf geantwoord of gearchiveerd). */
    afhandelenGmail: string[];
}

export function planSync(gebeurtenissen: HistorieGebeurtenis[], bestaand: Bestaand[], feiten: ReadonlyMap<string, MailFeiten>): SyncPlan {
    const gezienId = new Set(bestaand.map((b) => b.gmailId));
    const gezienMsg = new Set(bestaand.map((b) => b.messageId).filter((x): x is string => !!x));
    const toevoegen: MailFeiten[] = [];
    const afhandelen = new Set<string>();
    const open = (filter: (b: Bestaand) => boolean) => bestaand.filter((b) => b.status === 'open' && filter(b)).map((b) => b.id);

    for (const g of gebeurtenissen) {
        if (g.soort === 'label_weg') {
            if (g.labels.includes('INBOX')) open((b) => b.gmailId === g.gmailId).forEach((id) => afhandelen.add(id));
            continue;
        }
        const f = feiten.get(g.gmailId);
        if (!f) continue; // al weer weg in Gmail
        if (vanMij(f)) open((b) => b.threadId === f.threadId && !b.vanMij).forEach((id) => afhandelen.add(id));
        if (gezienId.has(f.gmailId) || (f.messageId && gezienMsg.has(f.messageId))) continue;
        gezienId.add(f.gmailId);
        if (f.messageId) gezienMsg.add(f.messageId);
        toevoegen.push(f);
    }
    return { toevoegen, afhandelenGmail: [...afhandelen] };
}
