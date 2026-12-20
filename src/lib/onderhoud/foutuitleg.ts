/**
 * Foutuitlegger: bij een rood bolletje de oorzaak in gewone taal, wat het raakt
 * en wat je kunt doen. Claude Haiku, één keer per fout (de melding onthoudt het).
 *
 * Krijgt alleen het bolletje en de laatste logregels van die taak; nooit mail,
 * klantgegevens of sleutels. Bij twijfel zegt hij dat, in plaats van te gokken.
 */
import type Anthropic from '@anthropic-ai/sdk';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Bolletje } from './bolletjes';
import { metKosten } from './kosten';

export const UITLEG_MODEL = 'claude-haiku-5-5';
export const KETTING_ONDERHOUD = 'onderhoud';

export interface Uitleg { oorzaak: string; raakt: string; voorstel: string; zeker: 'hoog' | 'middel' | 'laag' }

export interface LogRegel { gestart: string; gelukt: boolean; melding: string | null; httpStatus?: number | null }

/** Zuiver: de vraag aan Claude. Kort, met alleen wat nodig is. */
export function uitlegVraag(b: Bolletje, regels: LogRegel[]): string {
    const log = regels.slice(0, 10).map((r) => `- ${r.gestart} · ${r.gelukt ? 'gelukt' : 'MISLUKT'}${r.httpStatus ? ` · HTTP ${r.httpStatus}` : ''}${r.melding ? ` · ${r.melding.slice(0, 300)}` : ''}`).join('\n');
    return [
        `Geplande taak: ${b.taak} (${b.wat}).`,
        `Status: ${b.kleur}. ${b.reden}`,
        b.fout ? `Laatste foutmelding: ${b.fout.slice(0, 500)}` : 'Geen foutmelding.',
        `Laatste run: ${b.laatsteRun ?? 'nooit'}. Laatste gelukte run: ${b.laatsteGelukt ?? 'nooit'}.`,
        'Logregels (nieuw naar oud):',
        log || '- geen',
    ].join('\n');
}

export const UITLEG_SYSTEEM = `Je legt een fout in een geplande taak van een bedrijfsapp uit aan de eigenaar, een kok zonder programmeerkennis.
Antwoord alleen met JSON: {"oorzaak": "...", "raakt": "...", "voorstel": "...", "zeker": "hoog|middel|laag"}.
- oorzaak: wat er waarschijnlijk misgaat, in één of twee korte zinnen, gewone taal, Nederlands.
- raakt: wat de eigenaar ervan merkt (bijvoorbeeld: nieuwe mail komt niet binnen).
- voorstel: de eerstvolgende stap. Kan hij het zelf (opnieuw koppelen), zeg hoe. Anders: "reparatie laten bouwen".
- zeker: hoe zeker je bent. Weet je het niet, zeg dat in oorzaak en kies "laag". Verzin geen details.
Houd elk veld onder de 40 woorden. Geen tekst buiten de JSON.`;

/** Zuiver: het antwoord lezen. Kapot antwoord = een eerlijke "weet ik niet". */
export function leesUitleg(tekst: string): Uitleg {
    const json = tekst.slice(tekst.indexOf('{'), tekst.lastIndexOf('}') + 1);
    try {
        const j = JSON.parse(json) as Partial<Uitleg>;
        const zeker = j.zeker === 'hoog' || j.zeker === 'middel' || j.zeker === 'laag' ? j.zeker : 'laag';
        if (typeof j.oorzaak === 'string' && typeof j.raakt === 'string' && typeof j.voorstel === 'string') {
            return { oorzaak: j.oorzaak.slice(0, 400), raakt: j.raakt.slice(0, 300), voorstel: j.voorstel.slice(0, 300), zeker };
        }
    } catch { /* hieronder */ }
    return { oorzaak: 'De uitleg kwam niet goed terug. Kijk zelf naar de foutmelding.', raakt: 'Onbekend.', voorstel: 'Reparatie laten bouwen.', zeker: 'laag' };
}

/** Eén uitleg, met kosten geboekt op de ketting "onderhoud". */
export async function legUit(svc: SupabaseClient, anthropic: Anthropic, orgId: string, b: Bolletje, regels: LogRegel[]): Promise<Uitleg> {
    const r = await metKosten(svc, { orgId, ketting: KETTING_ONDERHOUD, klus: 'foutuitlegger' }, () => anthropic.messages.create({
        model: UITLEG_MODEL,
        max_tokens: 1024,
        system: UITLEG_SYSTEEM,
        messages: [{ role: 'user', content: uitlegVraag(b, regels) }],
    }));
    const tekst = r.content.map((c) => (c.type === 'text' ? c.text : '')).join('');
    const uitleg = leesUitleg(tekst);
    if (uitleg.raakt === 'Onbekend.') console.warn('[foutuitleg] antwoord niet te lezen:', r.stop_reason, tekst.slice(0, 500));
    return uitleg;
}
