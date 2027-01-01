import { z } from 'zod';
import { checkRateLimit } from '@/lib/rateLimit';
import { createServiceSupabase } from '@/lib/supabase-server';
import { doel, tokenHash } from '@/lib/mailvoorkeur/ontvangst';
import { bevestigingsinstelling } from '@/lib/mailvoorkeur/bevestigen';
import { bevestigingspagina } from '@/lib/mailvoorkeur/bevestigingspagina';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const invoer = z.object({ doel,code:z.string().regex(/^[A-Za-z0-9_-]{43}$/) }).strict();

function antwoord(status:number) {
    return Response.json({ok:status===200},{status,headers:{'Cache-Control':'private, no-store'}});
}

function toegang(req:Request) {
    const config = bevestigingsinstelling();
    const url = new URL(req.url);
    return config && url.origin === config.origin && !url.search ? config : null;
}

// De link zelf, een voorvertoning of een mailprogramma kan niets bevestigen.
export function GET(req:Request) {
    return toegang(req) ? bevestigingspagina() : antwoord(404);
}

export async function POST(req:Request) {
    const config = toegang(req);
    if (!config) return antwoord(404);
    if (req.headers.get('origin') !== config.origin) return antwoord(403);
    if (req.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') return antwoord(415);
    if (!checkRateLimit('mailkeuze:' + config.org,120).allowed) return antwoord(429);
    if (Number(req.headers.get('content-length')) > 512) return antwoord(413);
    let gegevens:unknown;
    try {
        const body = await req.text();
        if (Buffer.byteLength(body) > 512) return antwoord(413);
        gegevens = JSON.parse(body);
    } catch { return antwoord(400); }
    const r = invoer.safeParse(gegevens);
    if (!r.success) return antwoord(400);
    try {
        const { data,error } = await createServiceSupabase().rpc('mail_bevestig_via_link',{
            p_org:config.org,p_doel:r.data.doel,p_code_hash:tokenHash(r.data.code),
        }).abortSignal(AbortSignal.timeout(4500));
        if (error || typeof data !== 'boolean') return antwoord(503);
        return antwoord(data ? 200 : 410);
    } catch { return antwoord(503); }
}
