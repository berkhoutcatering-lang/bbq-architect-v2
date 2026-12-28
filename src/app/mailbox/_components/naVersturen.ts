/** Is een klaargezet bericht echt verstuurd, dan onthoudt het kantoor dat bij de aanvraag, en hoor je hoe het met de bestelling staat. */
import { markeerGevraagd } from '@/app/kantoor/week/actions';
import { updateLeadStatus } from '@/app/verkoop/leads/actions';
import type { Klaargezet, Verstuurd } from './NieuweMailLade';

export async function naVersturen(k: Klaargezet | null | undefined, v: Verstuurd, meld: (tekst: string, soort: 'error' | 'warning' | 'success') => void): Promise<void> {
    const probeer = async (doe: () => Promise<object>, tekst: string): Promise<void> => {
        try { if (!('error' in (await doe()))) return; } catch { /* hieronder */ }
        meld(tekst, 'error');
    };
    if (k?.allergieOrder) await probeer(() => markeerGevraagd({ orderId: k.allergieOrder }), 'De mail is weg, maar "gevraagd" kon niet onthouden worden. Druk in de week op Al gevraagd.');
    if (k?.aanvraagLead) await probeer(() => updateLeadStatus({ id: k.aanvraagLead!, status: 'in_gesprek' }), 'De mail is weg, maar de aanvraag staat nog op nieuw.');
    if (!k?.inkoopOrder) return;
    /* De server heeft de bestelling bij het versturen al vastgelegd; hier alleen wat jij moet weten. */
    if (v.bestelling === 'ander_adres') meld('Verstuurd naar een ander adres dan dat van de leverancier. De bestelling staat nog klaar. Is hij zo besteld, druk dan in de kamer Bestellen op Ik heb dit besteld.', 'warning');
    else if (v.bestelling !== 'onderweg') meld('De mail is weg, maar de bestelling staat nog op klaar. Druk in de kamer Bestellen op Ik heb dit besteld, anders bestel je dubbel.', 'error');
    else if (v.tekst.trim() === k.tekst.trim()) meld('De bestelling staat nu bij Onderweg.', 'success');
    else meld('De bestelling staat nu bij Onderweg, met de aantallen van voor je wijziging. Bestelde je iets anders, pas dat dan aan bij de ontvangst.', 'warning');
}
