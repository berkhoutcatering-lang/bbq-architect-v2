'use server';
import { createServerSupabase } from '@/lib/supabase-server';
import { z } from 'zod';

const opdracht=z.object({org:z.uuid(),gebruiker:z.uuid(),nummer:z.string().min(1).max(100).nullable()}).strict();
const regels=z.array(z.object({
    code:z.string(),naam:z.string(),telefoon:z.string(),dag:z.iso.date(),van:z.string(),tot:z.string(),
    titel:z.string(),aantal:z.int().positive(),bedrag:z.int().positive(),status:z.enum(['Afgehaald','Te ontvangen','Geannuleerd']),
    inhoud:z.array(z.object({naam:z.string(),eenheid:z.string(),hoeveelheid:z.number().positive()})),
}));
export type Reservering=z.infer<typeof regels>[number];

export async function reserveringen(keuze:unknown):Promise<Reservering[]|null>{
    const r=opdracht.safeParse(keuze);
    if(!r.success)return null;
    const {org,gebruiker,nummer}=r.data;
    try{
        const db=await createServerSupabase();
        const sessie=await db.auth.getUser();
        if(sessie.error||sessie.data.user?.id!==gebruiker)return null;
        const {data,error}=await db.rpc('weekactie_beheer',{p_org:org,p_gebruiker:gebruiker,p_nummer:nummer})
            .abortSignal(AbortSignal.timeout(8000));
        return error?null:regels.parse(data);
    }catch{return null;}
}
