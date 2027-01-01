import 'server-only';

import { z } from 'zod';
import { createServiceSupabase } from '@/lib/supabase-server';
import { instelling } from './ontvangst';
import { opdracht, type CampagneBron } from './campagneServer';

const verwijzing = z.object({id:z.uuid(), campagne:z.uuid(), inschrijving:z.uuid()}).strict();

async function rpc(naam:string, argumenten:Record<string,unknown>):Promise<unknown> {
    const { data,error } = await createServiceSupabase().rpc(naam,argumenten)
        .abortSignal(AbortSignal.timeout(4500));
    if (error) throw Error('Register onbereikbaar');
    return data;
}

type Lees = (org:string,campagne:string,inschrijving:string)=>Promise<unknown>;

/** Het register bewaart geen leesbaar afmeldtoken. Lever de onveranderlijke bron apart aan.
 * De tijdtaak gebruikt leesBrief. Een ontbrekende of afwijkende versie valt af.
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
