// Alleen de historische proef in campagne.mjs gebruikt de oude planningsfunctie.
// De huidige migratie biedt deze functie niet aan. De winkel werkt met mail_inplannen.
import { z } from 'zod';
import { createServerSupabase, createServiceSupabase } from '@/lib/supabase-server';
import { instelling, tokenHash } from '@/lib/mailvoorkeur/ontvangst';
import { opdracht, planKenmerk } from '@/lib/mailvoorkeur/campagneServer';

async function gebruiker() {
    const db = await createServerSupabase();
    const { data,error } = await db.auth.getUser();
    return !error && data.user?.id && z.uuid().safeParse(data.user.id).success ? data.user.id : null;
}

async function rpc(naam:string, argumenten:Record<string,unknown>):Promise<unknown> {
    const { data,error } = await createServiceSupabase().rpc(naam,argumenten)
        .abortSignal(AbortSignal.timeout(4500));
    if (error) throw Error('Register onbereikbaar');
    return data;
}

export async function legAkkoordVast(selectie:unknown[], sluit:number) {
    try {
        const org = instelling()?.org;
        const door = org && await gebruiker();
        const lijst = z.array(opdracht).nonempty().safeParse(selectie);
        if (!org || !door || !lijst.success || !Number.isSafeInteger(sluit)) return false;
        const regels = lijst.data;
        const kop = regels[0];
        if (kop.org!==org || kop.op<=Date.now() || kop.op>=sluit ||
            regels.some(r=>r.org!==org || r.campagne!==kop.campagne || r.op!==kop.op || r.van!==kop.van ||
                r.website!==kop.website || r.onderwerp!==kop.onderwerp || r.tekst!==kop.tekst) ||
            new Set(regels.map(r=>r.inschrijving)).size!==regels.length ||
            new Set(regels.map(r=>r.email)).size!==regels.length) return false;
        return await rpc('mail_plan',{
            p_org:org,p_door:door,p_campagne:kop.campagne,p_op:new Date(kop.op).toISOString(),
            p_sluit:new Date(sluit).toISOString(),
            p_regels:regels.map(r=>({inschrijving:r.inschrijving,kenmerk:planKenmerk(r),token_hash:tokenHash(r.afmeldToken)})),
        })===true;
    } catch { return false; }
}

export async function trekAkkoordIn(campagne:string) {
    try {
        const org = instelling()?.org;
        if (!org || !z.uuid().safeParse(campagne).success) return false;
        const door = await gebruiker();
        return !!door && await rpc('mail_intrekken',{p_org:org,p_door:door,p_campagne:campagne})===true;
    } catch { return false; }
}
