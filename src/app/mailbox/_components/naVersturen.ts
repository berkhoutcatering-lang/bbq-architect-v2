/** Is een klaargezet bericht echt verstuurd, dan onthoudt het kantoor dat bij de bestelling of de aanvraag. */
import { markeerGevraagd } from '@/app/kantoor/week/actions';
import { updateLeadStatus } from '@/app/verkoop/leads/actions';
import type { Klaargezet } from './NieuweMailLade';

export async function naVersturen(k: Klaargezet | null | undefined, meld: (tekst: string) => void): Promise<void> {
    const probeer = async (doe: () => Promise<object>, tekst: string) => {
        try { if ('error' in (await doe())) meld(tekst); } catch { meld(tekst); }
    };
    if (k?.allergieOrder) await probeer(() => markeerGevraagd({ orderId: k.allergieOrder }), 'De mail is weg, maar "gevraagd" kon niet onthouden worden. Druk in de week op Al gevraagd.');
    if (k?.aanvraagLead) await probeer(() => updateLeadStatus({ id: k.aanvraagLead!, status: 'in_gesprek' }), 'De mail is weg, maar de aanvraag staat nog op nieuw.');
}
