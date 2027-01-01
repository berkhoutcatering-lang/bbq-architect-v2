import 'server-only';

import { z } from 'zod';
import { createServerSupabase, createServiceSupabase } from '@/lib/supabase-server';
import { vandaagISO } from '@/lib/websiteBijsturing';
import { laadBron } from './laden';
import { bereken, euro, leesOpzet, MAX_LEEFTIJD } from './pakket';

const basis=z.object({ org:z.uuid(), gebruiker:z.uuid() });
const aanvraag=z.discriminatedUnion('actie',[
    basis.extend({ actie:z.literal('bekijk') }).strict(),
    basis.extend({ actie:z.literal('intrekken'), akkoord:z.literal(true), versie:z.string().min(1).max(64) }).strict(),
    basis.extend({ actie:z.literal('plaatsen'), online:z.boolean().optional(), akkoord:z.literal(true), opzet:z.string().max(20000), gelezen:z.int(),
        titel:z.string().min(1).max(80), tekst:z.string().min(1).max(400), van:z.string().length(10), tot:z.string().length(10),
        versie:z.string().min(1).max(64).nullable() }).strict(),
]);
const rij=z.object({
    organization_id:z.uuid(),updated_at:z.string().min(1).max(64),weekaanbod_van:z.string().nullable(),
    weekaanbod_tot:z.string().nullable(),weekaanbod_titel:z.string().nullable(),weekaanbod_tekst:z.string().nullable(),
    weekaanbod_producten:z.array(z.string()),uitverkocht:z.array(z.string()),sluiting_actief:z.boolean(),sluiting_tot:z.string().nullable(),
});
const velden='organization_id,updated_at,weekaanbod_van,weekaanbod_tot,weekaanbod_titel,weekaanbod_tekst,weekaanbod_producten,uitverkocht,sluiting_actief,sluiting_tot';

export type Webstand={online?:boolean;versie:string|null; huidige:{titel:string;tekst:string;van:string;tot:string;eigen:boolean}|null};
export type Webuitkomst={fout:string}|{stand:Webstand;melding:string;reserveren?:string};

function status(r:z.infer<typeof rij>|null):Webstand {
    const actief=r?.weekaanbod_van && r.weekaanbod_tot && r.weekaanbod_tot>=vandaagISO();
    return {online:process.env.HB_WEEKPAKKET_ONLINE==='aan',versie:r?.updated_at??null,huidige:actief && r ? {
        titel:r.weekaanbod_titel??'Bestaand aanbod',tekst:r.weekaanbod_tekst??'',
        van:r.weekaanbod_van!,tot:r.weekaanbod_tot!,eigen:r.weekaanbod_producten.length===1 && r.weekaanbod_producten[0]==='weekpakket',
    }:null};
}

// Het doel komt uit de serverconfiguratie. Geen door de browser opgegeven URL of doorverwijzing.
async function bereikbaar(slug:string){
    const site=process.env.HB_WEEKPAKKET_SITE;
    if(!site || !/^https:\/\/[a-z0-9.-]+$/.test(site))return false;
    const r=await fetch(site+'/api/weekpakket',{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(4500)});
    if(!r.ok)return false;
    const antwoord=await r.json();
    return antwoord?.gereed===true && antwoord.winkel===slug && (antwoord.online===true)===(process.env.HB_WEEKPAKKET_ONLINE==='aan');
}

export async function verwerkWeekaanbod(keuze:unknown):Promise<Webuitkomst>{
    const k=aanvraag.safeParse(keuze);
    const geweigerd={fout:'Alleen de aangewezen actieve beheerder kan het weekaanbod beheren.'};
    if(!k.success)return {fout:'Controleer de actie en je akkoord.'};
    const q=k.data;
    if(process.env.HB_WEEKPAKKET!=='aan')return {fout:'De websitekoppeling staat uit. Je kunt de tekst controleren en kopiëren.'};
    if(q.org!==process.env.HB_WEEKPAKKET_ORGANISATIE_ID || q.gebruiker!==process.env.HB_WEEKPAKKET_BEHEERDER_ID)return geweigerd;
    try{
        const db=await createServerSupabase();
        const sessie=await db.auth.getUser();
        if(sessie.error || sessie.data.user?.id!==q.gebruiker)return geweigerd;
        const lid=await db.from('organization_members').select('organization_id,user_id,role,status')
            .eq('organization_id',q.org).eq('user_id',q.gebruiker).eq('status','active').eq('role','Admin').maybeSingle();
        if(lid.error || lid.data?.organization_id!==q.org || lid.data.user_id!==q.gebruiker || lid.data.status!=='active' || lid.data.role!=='Admin')return geweigerd;
        const tabel=()=>db.from('website_bijsturing');
        const oud=await tabel().select(velden).eq('organization_id',q.org).maybeSingle();
        if(oud.error)throw Error();
        const r=rij.nullable().parse(oud.data);
        if(r && r.organization_id!==q.org)return geweigerd;
        const stand=status(r);
        if(q.actie==='bekijk')return {stand,melding:stand.huidige?'Controleer de bestaande actie.':'Er is geen lopend of gepland weekaanbod.'};
        const gewijzigd={fout:'Het weekaanbod is gewijzigd. Lees de website-instellingen opnieuw.'};
        if(q.versie!==stand.versie)return gewijzigd;
        const wis={weekaanbod_van:null,weekaanbod_tot:null,weekaanbod_titel:null,weekaanbod_tekst:null,weekaanbod_producten:[] as string[]};
        let wijziging;
        if(q.actie==='intrekken'){
            if(!stand.huidige?.eigen || !r)return gewijzigd;
            wijziging=wis;
        }else{
            if(stand.huidige)return {fout:'Een lopend of gepland aanbod blijft staan. Trek het eerst afzonderlijk in.'};
            if(r?.uitverkocht.includes('weekpakket') || (r?.sluiting_actief && (!r.sluiting_tot || !(Date.parse(r.sluiting_tot)<=Date.now()))))
                return {fout:'De winkel is gesloten of het weekpakket is uitverkocht.'};
            const p=leesOpzet(q.opzet);
            if(!p || q.gelezen>Date.now() || Date.now()-q.gelezen>=MAX_LEEFTIJD)return {fout:'Ververs de voorraad en controleer het pakket opnieuw.'};
            const winkel=await db.from('organizations').select('id,slug').eq('id',q.org).single();
            if(winkel.error || winkel.data?.id!==q.org || !winkel.data.slug || !await bereikbaar(winkel.data.slug))
                return {fout:'De website bevestigt deze winkel of de weekactie niet. Controleer de website-instellingen.'};
            const bron=await laadBron(db,q.org);
            const concept=bereken(p,bron,new Date()).concept;
            const nieuw=concept?.web;
            if(!nieuw || Date.now()-q.gelezen>=MAX_LEEFTIJD || (stand.online?concept?.intro:nieuw.tekst)!==q.tekst || nieuw.titel!==q.titel ||
                nieuw.van!==q.van || nieuw.tot!==q.tot || Array.from(q.titel+q.tekst).some(c=>c.charCodeAt(0)<32 && c!=='\n'))
                return {fout:'Controleer de actuele voorraad, tekst, prijs en afhaalmomenten opnieuw.'};
            if(stand.online){
                if(q.online!==true)return {fout:'Lees de online verkoopinstellingen opnieuw.'};
                if(euro(p.prijs)>99999)return {fout:'De toonbank accepteert maximaal € 999,99 per pakket.'};
                const res=await createServiceSupabase().rpc('weekactie_plaats',{
                    p_org:q.org,p_beheerder:q.gebruiker,p_versie:q.versie,p_titel:nieuw.titel,p_tekst:q.tekst,
                    p_prijs:euro(p.prijs),p_opzet:p,
                }).abortSignal(AbortSignal.timeout(8000));
                if(res.error?.code==='WP003')return {fout:'Controleer voorraad, bewaardatum, verkoopprijs, btw en capaciteit. Statiegeld valt buiten deze actie.'};
                if(res.error?.code==='WP002')return {fout:'Kies afhaalmomenten binnen één jaar.'};
                if(res.error)throw Error();
                const geplaatst=rij.parse(res.data);
                if(geplaatst.organization_id!==q.org)throw Error();
                return {stand:status(geplaatst),reserveren:process.env.HB_WEEKPAKKET_SITE+'/#weekpakket',melding:'Online reserveren staat aan. Controleer de homepage en de afhaallijst.'};
            }
            if(q.online===true)return {fout:'Online reserveren staat inmiddels uit. Controleer opnieuw.'};
            wijziging={weekaanbod_van:nieuw.van,weekaanbod_tot:nieuw.tot,weekaanbod_titel:nieuw.titel,weekaanbod_tekst:nieuw.tekst,weekaanbod_producten:['weekpakket']};
        }
        // Eén rij per winkel. Nooit upsert, anders kan een nieuw voorstel het eerste meteen overschrijven.
        const patch={...wijziging,updated_at:new Date().toISOString()};
        const vraag=r ? tabel().update(patch).eq('organization_id',q.org).eq('updated_at',r.updated_at)
            : tabel().insert({...patch,organization_id:q.org});
        const uit=await vraag.select(velden).single();
        if(uit.error || !uit.data)throw Error();
        const resultaat=rij.parse(uit.data);
        if(resultaat.organization_id!==q.org)throw Error();
        return {stand:status(resultaat),melding:q.actie==='plaatsen'?'Aanbod opgeslagen voor de website. Controleer straks de homepage.':'Weekpakket ingetrokken. De site kan nog kort de vorige versie tonen.'};
    }catch{
        return {fout:'De uitkomst is niet bevestigd. Lees eerst het huidige weekaanbod opnieuw.'};
    }
}
