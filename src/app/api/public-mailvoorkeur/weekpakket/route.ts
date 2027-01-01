import { timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { checkRateLimit } from '@/lib/rateLimit';
import { createServiceSupabase } from '@/lib/supabase-server';

// Serverbrug van de eigen website. Geen aanmelding voor marketing of opslag van de gegevens in logs.
export const runtime='nodejs';
export const dynamic='force-dynamic';
const aanvraag=z.object({
    pakket:z.uuid(),vak:z.int().min(0).max(1),aantal:z.int().min(1).max(10),sleutel:z.uuid(),
    naam:z.string().trim().min(1).max(60).regex(/^[^\x00-\x1f\x7f]+$/),
    telefoon:z.string().trim().regex(/^\+?[0-9 -]{8,23}$/).refine(t=>/^\d{8,15}$/.test(t.replace(/\D/g,''))),
}).strict();
const uit=(status:number,data:unknown={})=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store'}});
function toegang(req:Request){
    const sleutel=process.env.HB_WEEKPAKKET_SLEUTEL,org=process.env.HB_WEEKPAKKET_ORGANISATIE_ID;
    if(process.env.HB_WEEKPAKKET!=='aan'||process.env.HB_WEEKPAKKET_ONLINE!=='aan'||!org||!z.uuid().safeParse(org).success||
        !sleutel||!/^[A-Za-z0-9_-]{32,128}$/.test(sleutel)||new URL(req.url).search)return null;
    const kreeg=Buffer.from(req.headers.get('authorization')??''),verwacht=Buffer.from('Bearer '+sleutel);
    return kreeg.length===verwacht.length && timingSafeEqual(kreeg,verwacht)?org:null;
}
export async function GET(req:Request){
    const org=toegang(req);
    if(!org)return uit(404);
    try{
        const {data,error}=await createServiceSupabase().rpc('weekactie_lees',{p_org:org}).abortSignal(AbortSignal.timeout(4200));
        return error||!data?.winkel?uit(503):uit(200,data);
    }catch{return uit(503);}
}
export async function POST(req:Request){
    const org=toegang(req);
    if(!org)return uit(404);
    if(!checkRateLimit('weekpakket:'+org,80).allowed)return uit(429);
    if(req.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json')return uit(415);
    if(Number(req.headers.get('content-length'))>2048)return uit(413);
    let invoer:unknown;
    try{
        const tekst=await req.text();
        if(Buffer.byteLength(tekst)>2048)return uit(413);
        invoer=JSON.parse(tekst);
    }catch{return uit(400);}
    const r=aanvraag.safeParse(invoer);
    if(!r.success)return uit(422);
    const x=r.data;
    try{
        const {data,error}=await createServiceSupabase().rpc('weekactie_reserveer',{p_org:org,p_actie:x.pakket,
            p_vak:x.vak,p_aantal:x.aantal,p_naam:x.naam,p_telefoon:x.telefoon,p_sleutel:x.sleutel}).abortSignal(AbortSignal.timeout(7000));
        if(error)return uit(503);
        if(!data)return uit(409);
        return uit(200,{code:data.code,bedrag:data.bedrag});
    }catch{return uit(503);}
}
