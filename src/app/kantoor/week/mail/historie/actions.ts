'use server';
import {createHmac,timingSafeEqual} from 'node:crypto';
import {z} from 'zod';
import {createServerSupabase,createServiceSupabase} from '@/lib/supabase-server';
import {tokenHash} from '@/lib/mailvoorkeur/ontvangst';
import {leesImport,type Proef} from '@/lib/mailvoorkeur/import';
import {inventariseerHistorie} from '@/lib/mailvoorkeur/historie';

const sessie=z.object({org:z.uuid(),gebruiker:z.uuid()}).strict();
const som=z.object({aantal:z.int().min(1).max(100),bestaand:z.int().nonnegative(),geblokkeerd:z.int().nonnegative()}).strict();
const controle=z.object({som,vervalt:z.int(),zegel:z.string().regex(/^[A-Za-z0-9_-]{43}$/)}).strict();
async function eigenaar(k:unknown){
    const {org,gebruiker}=sessie.parse(k);
    if(org!==process.env.HB_MAIL_ORGANISATIE_ID||gebruiker!==process.env.HB_MAIL_HISTORIE_EIGENAAR_ID)throw Error();
    const db=await createServerSupabase();
    const s=await db.auth.getUser();
    if(s.error||s.data.user?.id!==gebruiker)throw Error();
    const lid=await db.from('organization_members').select('role,status').eq('organization_id',org).eq('user_id',gebruiker).single();
    if(lid.error||lid.data?.role!=='Admin'||lid.data.status!=='active')throw Error();
    return {org,gebruiker,db};
}
export async function bekijkOudeWebsite(k:unknown){
    try{
        const {org,db}=await eigenaar(k);
        const r=await db.from('leads').select('organization_id,source,event_type,email,bericht',{count:'exact'})
            .eq('organization_id',org).eq('source','public_form').limit(500).abortSignal(AbortSignal.timeout(8000));
        if(r.error||!r.data||r.count!==r.data.length)return null;
        return inventariseerHistorie(r.data,org);
    }catch{return null;}
}
export async function controleerHistorie(k:unknown,tekst:unknown,akkoord:unknown=null):Promise<Proef|'verwerkt'|null>{
    try{
        const {org,gebruiker}=await eigenaar(k);
        const sleutel=process.env.HB_MAIL_TOKEN_SLEUTEL??'';
        if(!/^[A-Za-z0-9_-]{40,128}$/.test(sleutel)||[process.env.HB_MAIL_SLEUTEL,process.env.CRON_SECRET,
            process.env.SUPABASE_SERVICE_ROLE_KEY,process.env.HB_MAIL_RESEND_API_KEY].includes(sleutel))return null;
        const csv=leesImport(z.string().max(60000).parse(tekst));
        if(!csv.regels)return null;
        const regels=csv.regels.map(r=>({...r,hash:r.hash==='zonder_link'?
            tokenHash(JSON.stringify(['historie zonder oude link',org,r.email,r.doel])):r.hash}));
        const a=akkoord===null?null:controle.parse(akkoord);
        const vervalt=a?.vervalt??Date.now()+300000;
        const teken=(s:z.infer<typeof som>)=>createHmac('sha256',sleutel)
            .update(JSON.stringify(['historie-v1',org,gebruiker,regels,vervalt,s])).digest('base64url');
        if(a&&(vervalt<=Date.now()||!timingSafeEqual(Buffer.from(a.zegel),Buffer.from(teken(a.som)))))return null;
        const r=await createServiceSupabase().rpc('mail_historie',{p_org:org,p_door:gebruiker,p_regels:regels,p_akkoord:a?.som??null})
            .abortSignal(AbortSignal.timeout(12000));
        if(r.error)return null;
        const uit=som.parse(r.data);
        if(uit.aantal!==regels.length)return null;
        return a?'verwerkt':{som:uit,vervalt,zegel:teken(uit)};
    }catch{return null;}
}
