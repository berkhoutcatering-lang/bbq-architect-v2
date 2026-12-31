import { checkRateLimit } from '@/lib/rateLimit';
import { createServiceSupabase } from '@/lib/supabase-server';
import { ingang, tokenHash, winkel } from '@/lib/mailvoorkeur/ontvangst';

export const runtime = 'nodejs';

function antwoord(status: number, verwerkt?: boolean) {
    return Response.json({ ok:status === 200, verwerkt }, { status, headers:{'Cache-Control':'private, no-store'} });
}

/** Alleen de website praat met deze route. Geen adrescontrole, activering of verzender. */
export async function POST(req: Request) {
    const org = winkel(req.headers.get('authorization'));
    if (!org) return antwoord(404);
    if (new URL(req.url).search || req.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json')
        return antwoord(400);
    if (Number(req.headers.get('content-length')) > 4096) return antwoord(413);
    let invoer: unknown;
    try {
        const tekst = await req.text();
        if (Buffer.byteLength(tekst) > 4096) return antwoord(413);
        invoer = JSON.parse(tekst);
    } catch { return antwoord(400); }
    const r = ingang.safeParse(invoer);
    if (!r.success) return antwoord(422);
    const x = r.data;
    if (!checkRateLimit('mailvoorkeur:' + org + ':' + x.actie,120).allowed) return antwoord(429);
    try {
        const db = createServiceSupabase();
        const q = x.actie === 'aanmelden'
            ? db.rpc('mail_aanmelden', {
                p_org:org, p_email:x.email, p_specials:x.specials, p_herkomst:x.herkomst,
                p_versie:x.versie, p_tekst:x.tekst,
            })
            : db.rpc('mail_afmelden', {p_org:org,p_token_hash:tokenHash(x.token),p_doel:x.doel});
        const { data,error } = await q.abortSignal(AbortSignal.timeout(4500));
        if (error || typeof data !== 'boolean') return antwoord(503);
        if (x.actie === 'aanmelden') return antwoord(data ? 200 : 503);
        // False betekent dat alleen de blokkade voor een nog onbekende link is bewaard.
        return antwoord(200,data);
    } catch {
        return antwoord(503);
    }
}
