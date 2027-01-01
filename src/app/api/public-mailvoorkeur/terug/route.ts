import { Resend } from 'resend';
import { z } from 'zod';
import { createServiceSupabase } from '@/lib/supabase-server';
import { terugmelding } from '@/lib/mailvoorkeur/taak';

export const runtime = 'nodejs';

function antwoord(status:number) {
    return Response.json({ok:status===200},{status,headers:{'Cache-Control':'private, no-store'}});
}

const melding = z.object({
    type:z.enum(['email.complained','email.bounced']),
    data:z.object({
        from:z.string(), to:z.tuple([z.email().max(200)]),
        tags:z.object({hb_mail:z.string()}).optional(),
        bounce:z.object({type:z.string()}).optional(),
    }),
});

/** Controleer het ongewijzigde bericht met de Resend SDK. Ook herhaalde meldingen zijn veilig. */
export async function POST(req:Request) {
    const config = terugmelding();
    if (!config) return antwoord(404);
    const id = req.headers.get('svix-id'), timestamp = req.headers.get('svix-timestamp');
    const signature = req.headers.get('svix-signature');
    if (!id || !timestamp || !signature) return antwoord(401);
    if (Number(req.headers.get('content-length')) > 32768) return antwoord(413);
    let gebeurtenis:unknown;
    try {
        const payload = await req.text();
        if (Buffer.byteLength(payload) > 32768) return antwoord(413);
        gebeurtenis = new Resend(config.api).webhooks.verify({
            payload,headers:{id,timestamp,signature},webhookSecret:config.geheim,
        });
    } catch { return antwoord(401); }

    const soort = z.object({type:z.string()}).safeParse(gebeurtenis);
    if (!soort.success) return antwoord(422);
    if (!['email.complained','email.bounced'].includes(soort.data.type)) return antwoord(200);
    const r = melding.safeParse(gebeurtenis);
    if (!r.success) return antwoord(422);
    const {type,data} = r.data;
    if (data.from.toLowerCase() !== config.van) return antwoord(200);
    if (!data.tags?.hb_mail) return antwoord(422);
    if (data.tags.hb_mail !== config.label) return antwoord(200);
    if (type === 'email.bounced') {
        const aard = data.bounce?.type.toLowerCase();
        if (aard === 'transient' || aard === 'soft') return antwoord(200);
        if (aard !== 'permanent' && aard !== 'hard') return antwoord(422);
    }
    try {
        const {data:gelukt,error} = await createServiceSupabase().rpc('mail_blokkeren',{
            p_org:config.org,p_email:data.to[0].toLowerCase(),
            p_reden:type === 'email.complained' ? 'klacht' : 'harde_bounce',
        }).abortSignal(AbortSignal.timeout(4500));
        return antwoord(!error && gelukt === true ? 200 : 503);
    } catch { return antwoord(503); }
}
