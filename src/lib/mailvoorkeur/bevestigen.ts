import 'server-only';

import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { createServiceSupabase } from '@/lib/supabase-server';
import { doel, instelling, tokenHash } from './ontvangst';

const opdracht = z.object({ aan:z.email().max(200), doel, kenmerk:z.uuid() }).strict();
export const bevestigingspad = '/api/public-mailvoorkeur/bevestigen';

export function bevestigingsinstelling() {
    const org = instelling()?.org;
    const basis = process.env.HB_MAIL_BEVESTIGINGSORIGIN;
    if (!org || process.env.HB_MAIL_BEVESTIGING !== 'aan' || !basis) return null;
    try {
        const url = new URL(basis);
        if (url.protocol !== 'https:' || url.origin !== basis) return null;
        return { org, origin:url.origin };
    } catch { return null; }
}

const namen = {
    afhaalmoment: 'berichten over nieuw aanbod',
    specials: 'aanbiedingen',
} as const;

type Bezorg = (brief: { aan:string; onderwerp:string; tekst:string; kenmerk:string }) => Promise<boolean>;

/**
 * Alleen vanuit een vertrouwde servertaak met een expliciet gekozen bezorger.
 * Per aanroep hoogstens één doel voor één adres. Ook een onzekere uitkomst
 * mag nooit tot een tweede overdracht van dezelfde opdracht leiden.
 */
export async function verstuurVolgendeBevestiging(bezorg: Bezorg) {
    const config = bevestigingsinstelling();
    if (!config || typeof bezorg !== 'function') return 'uit';
    try {
        const code = randomBytes(32).toString('base64url');
        const { data,error } = await createServiceSupabase().rpc('mail_bevestigingsbrief',{
            p_org:config.org, p_code_hash:tokenHash(code),
        }).abortSignal(AbortSignal.timeout(4500));
        if (error) return 'fout';
        if (data === null) return 'leeg';
        const r = opdracht.safeParse(data);
        if (!r.success) return 'fout';
        const { aan,doel,kenmerk } = r.data;
        const link = config.origin + bevestigingspad + '#' + doel + '.' + code;
        const tekst = [
            'Hoi,',
            'Je adres is opgegeven voor ' + namen[doel] + ' van Hop & Bites.',
            'Wil je deze mails krijgen? Open de link en bevestig je keuze op de pagina. De link is 24 uur geldig.',
            link,
            'Je andere keuzes blijven hetzelfde. Heb je dit niet aangevraagd? Dan kun je deze mail negeren.',
            'Groet,\nMathijs · Hop & Bites',
        ].join('\n\n');
        try {
            const ok = await bezorg({aan,onderwerp:'Bevestig je keuze voor ' + namen[doel] + ' van Hop & Bites',
                tekst,kenmerk:'bevestiging/' + kenmerk});
            return ok === true ? 'overgedragen' : 'onzeker';
        } catch { return 'onzeker'; }
    } catch { return 'fout'; }
}
