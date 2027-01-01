import 'server-only';

import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { createServiceSupabase, createServerSupabase } from '@/lib/supabase-server';
import { brievenPerMinuut, instelling, tokenHash } from './ontvangst';
import { opdracht, planKenmerk } from './campagneServer';
import { briefRuimte, tijdstip } from './planning';

const winkel = opdracht.pick({org:true,van:true,website:true});
const wie = z.object({org:z.uuid(),gebruiker:z.uuid()}).strict();
const invoer = wie.extend({
    brief:opdracht.pick({onderwerp:true,tekst:true}), moment:z.string().length(16), sluit:z.string().length(16),
});
const bewijs = z.object({id:z.uuid(), vervalt:z.number().int().positive(), zegel:z.string().regex(/^[A-Za-z0-9_-]{43}$/)}).strict();
const lid = z.object({id:z.uuid(),email:z.email().max(200)}).strict();
const kern = opdracht.pick({op:true,van:true,website:true,onderwerp:true,tekst:true,email:true});
const opgeslagen = kern.extend({kenmerk:z.string().regex(/^[0-9a-f]{64}$/)});
const actief = z.object({id:z.uuid(),onderwerp:opdracht.shape.onderwerp,op:z.number().int().positive(),aantal:z.number().int().positive(),
    onzeker:z.number().int().nonnegative(),bezig:z.number().int().nonnegative()});

function sleutel() {
    const s = process.env.HB_MAIL_TOKEN_SLEUTEL ?? '';
    if (!/^[A-Za-z0-9_-]{40,128}$/.test(s) ||
        [process.env.HB_MAIL_SLEUTEL, process.env.CRON_SECRET, process.env.RESEND_API_KEY,
            process.env.SUPABASE_SERVICE_ROLE_KEY,process.env.HB_MAIL_RESEND_API_KEY,
            process.env.HB_MAIL_WEBHOOK_SECRET].includes(s)) return null;
    return s;
}

export function planningInstelling() {
    const org = instelling()?.org;
    if (!org || process.env.HB_MAIL_PLANNING!=='aan' || !sleutel()) return null;
    const r = winkel.safeParse({org, van:process.env.HB_MAIL_VAN, website:process.env.HB_MAIL_WEBSITE});
    return r.success ? r.data : null;
}

function hmac(doel:string, waarden:unknown[]) {
    const s = sleutel();
    if (!s) throw Error('Onvolledige configuratie');
    return createHmac('sha256',s).update(JSON.stringify([doel,...waarden]),'utf8').digest('base64url');
}

function afmelden(org:string,campagne:string,inschrijving:string) {
    return hmac('hop-bites/afmelden/specials/v1',[org,campagne,inschrijving]);
}

async function rpc(naam:string, args:Record<string,unknown>):Promise<unknown> {
    const { data,error } = await createServiceSupabase().rpc(naam,args).abortSignal(AbortSignal.timeout(6000));
    if (error) throw Error('Register onbereikbaar');
    return data;
}

async function eigenaar(keuze:unknown) {
    const cfg = planningInstelling();
    const r = wie.safeParse(keuze);
    if (!cfg || !r.success || r.data.org!==cfg.org) return null;
    const db = await createServerSupabase();
    const {data,error} = await db.auth.getUser();
    if (error || data.user?.id!==r.data.gebruiker) return null;
    return {...cfg, door:r.data.gebruiker};
}

/** Geen afmeldtoken, e-mailadres of selectie komt in het bewijs voor de browser. */
export async function bereidVoor(waarde:unknown, akkoord?:unknown) {
    try {
        const {org,gebruiker,brief,moment,sluit}=invoer.parse(waarde);
        const cfg = await eigenaar({org,gebruiker});
        const op=tijdstip(moment), einde=tijdstip(sluit), tempo=brievenPerMinuut();
        if (!cfg || !tempo || !op || !einde || op<=Date.now() || op>=einde) return null;
        const {door,van,website}=cfg;
        const lijst = z.array(lid).nonempty().parse(await rpc('mail_selectie',{p_org:org,p_door:door}));
        const controle = akkoord===undefined ? null : bewijs.parse(akkoord);
        const id=controle?.id ?? randomUUID();
        const vervalt=controle?.vervalt ?? Math.min(op,Date.now()+10*60000);
        const zegel=hmac('hop-bites/goedkeuring/v1',[org,door,id,vervalt,van,website,brief.onderwerp,brief.tekst,op,einde,tempo,
            lijst.map(l=>[l.id,l.email])]);
        if (!controle) return {staat:'voorbeeld' as const, aantal:lijst.length, bewijs:{id,vervalt,zegel},website,tempo};
        if (lijst.length>briefRuimte(op,einde,tempo) || vervalt<=Date.now() || !timingSafeEqual(Buffer.from(zegel),Buffer.from(controle.zegel))) return null;

        const regels=lijst.map(l=>{
            const afmeldToken=afmelden(org,id,l.id);
            const kenmerk=planKenmerk({org,campagne:id,inschrijving:l.id,email:l.email,afmeldToken,
                ...brief,op,website,van,doel:'specials',versie:3});
            if (!kenmerk) throw Error('Afwijkende brief');
            return {inschrijving:l.id,kenmerk,token_hash:tokenHash(afmeldToken)};
        });
        const ok=await rpc('mail_inplannen',{
            p_org:org,p_door:door,p_campagne:id,p_op:new Date(op).toISOString(),
            p_sluit:new Date(einde).toISOString(),p_regels:regels,p_inhoud:{...brief,van,website,tempo},
        });
        return ok===true ? {staat:'ingepland' as const,id,aantal:lijst.length} : null;
    } catch { return null; }
}

export async function overzicht(keuze:unknown) {
    try {
        const cfg=await eigenaar(keuze);
        if (!cfg) return null;
        return z.array(actief).parse(await rpc('mail_planning',{p_org:cfg.org,p_door:cfg.door}));
    } catch { return null; }
}

export async function annuleer(keuze:unknown,id:unknown) {
    try {
        const cfg=await eigenaar(keuze);
        if (!cfg || !z.uuid().safeParse(id).success) return false;
        return await rpc('mail_intrekken',{p_org:cfg.org,p_door:cfg.door,p_campagne:id})===true;
    } catch { return false; }
}

/** Alleen op de server, voor de geclaimde opdracht. Een gewijzigde sleutel of ander adres stopt de taak. */
export async function leesBrief(org:string,campagne:string,inschrijving:string):Promise<unknown> {
    try {
        const cfg=planningInstelling();
        if (!cfg || cfg.org!==org || !z.uuid().safeParse(campagne).success || !z.uuid().safeParse(inschrijving).success) return null;
        const {kenmerk,...inhoud}=opgeslagen.parse(await rpc('mail_inhoud',{p_org:org,p_campagne:campagne,p_inschrijving:inschrijving}));
        if (inhoud.van!==cfg.van || inhoud.website!==cfg.website) return null;
        const brief={...inhoud,org,campagne,inschrijving,doel:'specials',versie:3,afmeldToken:afmelden(org,campagne,inschrijving)};
        return planKenmerk(brief)===kenmerk ? brief : null;
    } catch { return null; }
}
