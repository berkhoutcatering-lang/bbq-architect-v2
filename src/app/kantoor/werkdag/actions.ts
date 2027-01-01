'use server';
import {z} from 'zod';
import {revalidatePath} from 'next/cache';
import {createServerSupabase} from '@/lib/supabase-server';
import {verversNaAfloop} from '@/lib/website/verversSignaal';
import {evalueerWinkelMeldingen} from '@/lib/voorraad/meldingen';
import {afhaal,groepeer,invoer,plannen,stand,type Dag,type Plan} from '@/lib/werkdag/dag';

const wie=z.object({org:z.uuid(),kok:z.uuid()}).strict();
const fout='Kies je eigen winkel en meld je aan als beheerder.';
async function toegang(input:unknown) {
    const {org,kok}=wie.parse(input);
    const db=await createServerSupabase();
    const sessie=await db.auth.getUser();
    if(sessie.error||sessie.data.user?.id!==kok)throw Error();
    // Elke RPC controleert de actieve Admin-rol voor deze winkel opnieuw.
    return {db,org,kok,args:{p_org:org,p_kok:kok}};
}
export async function leesDag(input:unknown):Promise<{dag:Dag}|{error:string}>{
    try {
        const {db,args,org,kok}=await toegang(input);
        const [bron,orders]=await Promise.all([
            db.rpc('werkdag_lees',{...args,p_kort:false}).abortSignal(AbortSignal.timeout(12000)),
            db.rpc('weekactie_beheer',{p_org:org,p_gebruiker:kok,p_nummer:null}).abortSignal(AbortSignal.timeout(9000)),
        ]);
        if(bron.error)return {error:bron.error.code==='42501'?fout:'Werkdag niet beschikbaar. Controleer de installatie en de verbinding.'};
        const d=stand.safeParse(bron.data);
        if(!d.success)return {error:'De winkel gaf onvolledige gegevens. Controleer de winkel en ververs.'};
        const a=afhaal.safeParse(orders.data);
        const site=process.env.HB_WEEKPAKKET==='aan'&&process.env.HB_WEEKPAKKET_ORGANISATIE_ID===org;
        return {dag:{...d.data,orders:!orders.error&&a.success?groepeer(a.data):null,
            kanalen:{site,online:site&&process.env.HB_WEEKPAKKET_ONLINE==='aan',mail:process.env.HB_MAIL_PLANNING==='aan'&&process.env.HB_MAIL_TAAK==='aan'&&process.env.HB_MAIL_ORGANISATIE_ID===org}}};
    }catch{return {error:fout};}
}
export async function leesPlannen(input:unknown):Promise<Plan[]|null>{
    try{
        const {db,args}=await toegang(input);
        const r=await db.rpc('werkdag_lees',{...args,p_kort:true}).abortSignal(AbortSignal.timeout(8000));
        return r.error?null:plannen.parse(r.data.plannen);
    }catch{return null;}
}
export async function werkBij(input:unknown,keuze:unknown):Promise<string|null>{
    const q=invoer.safeParse(keuze);
    if(!q.success)return 'Controleer je invoer.';
    const {actie,...data}=q.data;
    const twijfel='De uitkomst is niet bevestigd. Ververs eerst en controleer de stand.';
    try{
        const {db,args,org}=await toegang(input);
        const r=await db.rpc('werkdag_schrijf',{...args,p_actie:actie,p_data:data}).abortSignal(AbortSignal.timeout(12000));
        if(r.error?.code==='42501')return fout;
        if(r.error?.code==='WD002')return 'Er is al iets gewijzigd. Ververs en controleer de laatste stand.';
        if(r.error?.code==='WD001')return 'Controleer de invoer en je bevestiging.';
        if(r.error||r.data?.ok!==true)return twijfel;
        try{
            if(q.data.actie==='eerste'){
                revalidatePath('/voorraad/winkel');verversNaAfloop();
                await evalueerWinkelMeldingen(org,[q.data.product]);
            }
            if(actie==='bestel')revalidatePath('/winkel/bestellijst');
            revalidatePath('/kantoor/werkdag');
        }catch{console.warn('Gegevens bewaard. Controleer de vernieuwde werkdag.');}
        return null;
    }catch{return twijfel;}
}
