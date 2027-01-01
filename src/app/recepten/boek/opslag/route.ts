import {z} from 'zod';
import {createServerSupabase} from '@/lib/supabase-server';

const vraag=z.object({
    org:z.uuid(),kok:z.uuid(),vak:z.string().regex(/^(boek|etiket\/(W(0[1-9]|1\d|20)|eigen-[a-zA-Z0-9-]{1,60}))$/),
    versie:z.int().nonnegative(),nr:z.int().min(0).max(79),
    reeks:z.uuid().nullable(),aantal:z.int().min(1).max(80).nullable(),stuk:z.string().min(1).max(750000).nullable(),
}).strict();
function stuur(status:number,data:unknown=null){
    return Response.json(data,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
}
export async function POST(req:Request){
    if(req.headers.get('x-hb-keuken')!=='1' || req.headers.get('content-type')!=='application/json'
      || (req.headers.has('sec-fetch-site') && req.headers.get('sec-fetch-site')!=='same-origin')
      || (req.headers.has('origin') && req.headers.get('origin')!==new URL(req.url).origin))return stuur(403);
    if(Number(req.headers.get('content-length'))>3500000)return stuur(413);
    try{
        const q=vraag.safeParse(await req.json());
        if(!q.success)return stuur(400);
        const {org,kok,vak,versie,nr,reeks,aantal,stuk}=q.data;
        const db=await createServerSupabase();
        const sessie=await db.auth.getUser();
        if(sessie.error || sessie.data.user?.id!==kok)return stuur(403);
        // De RPC toetst auth.uid() en het actieve beheerderslidmaatschap op elk deel.
        const r=await db.rpc('keukenboek_kopie',{p_org:org,p_kok:kok,p_vak:vak,p_versie:versie,p_nr:nr,
            p_reeks:reeks,p_aantal:aantal,p_stuk:stuk}).abortSignal(AbortSignal.timeout(15000));
        if(r.error)return stuur(r.error.code==='KB002'?409:r.error.code==='42501'?403:r.error.code==='KB001'?400:503);
        return stuur(200,{org,kok,vak,nr,resultaat:r.data});
    }catch{return stuur(503);}
}
