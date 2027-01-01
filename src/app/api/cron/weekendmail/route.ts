import { timingSafeEqual } from 'node:crypto';
import { metLogboek } from '@/lib/cron/logboek';
import { draaiMailtaak } from '@/lib/mailvoorkeur/taak';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

function antwoord(status:number,inhoud:unknown = {ok:false}) {
    return Response.json(inhoud,{status,headers:{'Cache-Control':'private, no-store'}});
}

function geldig(req:Request) {
    const geheim = process.env.CRON_SECRET;
    if (!geheim || geheim.length<16 || /\s/.test(geheim) ||
        [process.env.HB_MAIL_SLEUTEL, process.env.HB_MAIL_TOKEN_SLEUTEL, process.env.HB_MAIL_RESEND_API_KEY,
            process.env.HB_MAIL_WEBHOOK_SECRET, process.env.SUPABASE_SERVICE_ROLE_KEY].includes(geheim)) return false;
    const waarde = /^Bearer ([^\s]+)$/i.exec(req.headers.get('authorization') || '')?.[1];
    if (!waarde) return false;
    const a=Buffer.from(geheim), b=Buffer.from(waarde);
    return a.length === b.length && timingSafeEqual(a,b);
}

// Log uitsluitend de twee statussen, zonder adres, code, leverancierstekst of payload.
const gelogd = metLogboek('weekendmail',async (_req:Request) => {
    try {
        const resultaat = await draaiMailtaak();
        return antwoord(resultaat.ok ? 200 : 503,resultaat);
    } catch { return antwoord(503); }
});

async function run(req:Request) {
    // Vercel plant alleen productie. Een gedeelde preview mag ook met een
    // per ongeluk geërfde configuratie geen werk uit de wachtrij halen.
    if (process.env.HB_MAIL_TAAK !== 'aan' ||
        (process.env.VERCEL_ENV && process.env.VERCEL_ENV !== 'production')) return antwoord(404);
    if (!geldig(req)) return antwoord(401);
    if (req.method !== 'GET' && req.method !== 'POST') return antwoord(405);
    if (new URL(req.url).search || req.body !== null) return antwoord(400);
    return gelogd(req);
}

export const GET = run;
export const POST = run;
