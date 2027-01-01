import 'server-only';

import { z } from 'zod';
import { createServerSupabase, createServiceSupabase } from '@/lib/supabase-server';
import { instelling, tokenHash } from './ontvangst';
import { opdracht, planKenmerk, type CampagneBron } from './campagneServer';

const verwijzing = z.object({id:z.uuid(), campagne:z.uuid(), inschrijving:z.uuid()}).strict();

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

/** Alleen voor een latere vertrouwde serveractie na een expliciete klik op een gecontroleerde
 * selectie. Lees de getoonde versie opnieuw uit een vaste bron. Geef nooit browserdata door.
 * Alleen de vingerafdruk wordt bewaard, het akkoord kan geen ontvangers achteraf opnemen.
 */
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

type Lees = (org:string,campagne:string,inschrijving:string)=>Promise<unknown>;

/** Het register bewaart geen leesbaar afmeldtoken. Lever de onveranderlijke bron apart aan.
 * Een ontbrekende of afwijkende versie valt af. Er is geen actieve aanroeper.
 */
export function campagneBron(lees:Lees): CampagneBron {
    const org = instelling()?.org;
    return {
        async claim(winkel) {
            if (!org || winkel!==org) throw Error('Geen campagnebron');
            const stuk = await rpc('mail_pak',{p_org:org});
            if (stuk===null) return null;
            const {id,campagne,inschrijving} = verwijzing.parse(stuk);
            try {
                const r = opdracht.safeParse(await lees(org,campagne,inschrijving));
                const passend = r.success && r.data.org===org && r.data.campagne===campagne && r.data.inschrijving===inschrijving;
                return {id,inhoud:passend ? r.data : null};
            } catch { return {id,inhoud:null}; }
        },
        async toegestaan(id,kenmerk) {
            return !!org && await rpc('mail_check_brief',{p_org:org,p_id:id,p_kenmerk:kenmerk})===true;
        },
        async afronden(id,status) {
            if (!org || await rpc('mail_boek_brief',{p_org:org,p_id:id,p_status:status})!==true)
                throw Error('Onzeker resultaat');
        },
    };
}
