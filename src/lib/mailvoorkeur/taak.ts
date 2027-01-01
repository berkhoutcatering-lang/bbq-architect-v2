import 'server-only';

import { Resend } from 'resend';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { brievenPerMinuut, instelling } from './ontvangst';
import { maakBezorger, verwerkVolgende } from './campagneServer';
import { campagneBron } from './campagneBron';
import { bevestigingsinstelling, verstuurVolgendeBevestiging } from './bevestigen';
import { leesBrief, planningInstelling } from './inhoud';

/** Blokkades blijven ook bij een gepauzeerde verzendtaak binnenkomen. */
export function terugmelding() {
    const org = process.env.HB_MAIL_ORGANISATIE_ID;
    const van = process.env.HB_MAIL_VAN;
    const api = process.env.HB_MAIL_RESEND_API_KEY;
    const geheim = process.env.HB_MAIL_WEBHOOK_SECRET;
    if (process.env.HB_MAIL_TERUG !== 'aan' || !org || !z.uuid().safeParse(org).success ||
        !van || !z.email().max(200).safeParse(van).success ||
        !api || !/^re_[a-zA-Z0-9_-]{20,128}$/.test(api) ||
        !geheim || !/^whsec_[a-zA-Z0-9+/_-]{20,160}={0,2}$/.test(geheim)) return null;
    const label = createHash('sha256').update('weekendmail-'+org).digest('hex').slice(0,24);
    return { org,van:van.toLowerCase(),api,geheim,label };
}

type Uitkomst = { ok:boolean; bevestiging:string; campagne:string };

/** Hooguit één bevestiging en daarna een begrensde reeks. Na twintig seconden
 * geen nieuwe claim. De laatste brief heeft dan nog 34,5 s voor de bestaande
 * zes databaselimieten en de bezorglimiet. De route heeft 60 s inclusief log. */
export async function draaiMailtaak():Promise<Uitkomst> {
    const start=performance.now();
    const tempo=brievenPerMinuut();
    const resultaat = { ok:false, bevestiging:'uit', campagne:'uit' };
    const terug = terugmelding();
    const org = instelling()?.org;
    const planning = process.env.HB_MAIL_PLANNING || 'uit';
    const bevestigen = process.env.HB_MAIL_BEVESTIGING || 'uit';
    if (process.env.HB_MAIL_TAAK !== 'aan' || !terug || !org || org !== terug.org ||
        ![planning,bevestigen].every(v => v==='aan' || v==='uit') ||
        (planning !== 'aan' && bevestigen !== 'aan') ||
        (process.env.RESEND_BASE_URL && process.env.RESEND_BASE_URL !== 'https://api.resend.com')) return resultaat;

    const plan = planning === 'aan' ? planningInstelling() : null;
    if (planning === 'aan' && (!tempo || !plan || plan.org !== org || plan.van.toLowerCase() !== terug.van)) return resultaat;
    if (bevestigen === 'aan' && bevestigingsinstelling()?.org !== org) return resultaat;

    const client = new Resend(terug.api);
    const bezorg = maakBezorger({emails:{send:async (brief,instellingen)=>{
        // Resend 6.10 geeft de opties door aan fetch. Een afgebroken overdracht blijft onzeker.
        const opties = {...instellingen,signal:AbortSignal.timeout(6000),redirect:'error' as const};
        return client.emails.send({...brief,tags:[{name:'hb_mail',value:terug.label}]},opties);
    }}},terug.van);

    if (bevestigen === 'aan') {
        resultaat.bevestiging = await verstuurVolgendeBevestiging(bezorg);
        if (!['overgedragen','leeg'].includes(resultaat.bevestiging)) return resultaat;
    }
    if (plan) {
        const bron=campagneBron(leesBrief);
        const gezien=new Set<string>();
        const claim=bron.claim;
        bron.claim=async (winkel,nu)=>{
            const r=await claim(winkel,nu);
            if (r && gezien.has(r.id)) throw Error('Herhaalde claim');
            if (r) gezien.add(r.id);
            return r;
        };
        const dienst={van:terug.van,website:plan.website,bezorg};
        for (let i=0;i<tempo;i++) {
            // Geen voorselectie of parallelle verzending. Controleer per brief opnieuw.
            if (i || resultaat.bevestiging==='overgedragen') await new Promise<void>(ok=>setTimeout(ok,800));
            if (performance.now()-start>=20000) return {...resultaat,campagne:'tijdslimiet'};
            if (process.env.HB_MAIL_TAAK!=='aan' || process.env.HB_MAIL_PLANNING!=='aan' ||
                brievenPerMinuut()!==tempo) return {...resultaat,campagne:'gestopt'};
            const status=await verwerkVolgende(bron,dienst);
            if (status==='leeg') {
                if (!i) resultaat.campagne=status;
                break;
            }
            if (status==='onzeker' || status==='gestopt') return {...resultaat,campagne:status};
            if (status==='overgedragen' || !i) resultaat.campagne=status;
        }
    }
    return {...resultaat,ok:true};
}
