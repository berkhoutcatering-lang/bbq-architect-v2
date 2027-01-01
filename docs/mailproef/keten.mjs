// Vanuit de projectmap met node docs/mailproef/keten.mjs.
// Zonder omgevingsbestanden. Alle routes, klok, login en provider draaien in dit proces.
// PostgreSQL in geheugen, gesimuleerde Supabase-sessie en lokale maildienst.
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import {resolve} from 'node:path';
import { randomUUID,createHmac } from 'node:crypto';
import { build } from 'esbuild';
import { PGlite } from '@electric-sql/pglite';

const db = new PGlite();
const map=resolve('.');
const lees = naam => readFileSync(resolve(map,'docs/mailproef',naam),'utf8');
globalThis.proefklok=Date.now;
const postvak=[],logboek=[];
const org = '00000000-0000-4000-8000-000000000001';
const eigenaar = randomUUID();
let gebruiker = eigenaar;
const waarde = async (q,...waarden)=>(await db.query('SELECT '+q+' AS uit',waarden)).rows[0].uit;
const beheer = async sql=>db.exec('RESET ROLE; '+sql+'; SET LOCAL ROLE service_role;');
let aantal=0, fout=0;
function eis(werkelijk,verwacht) { aantal++; assert.deepEqual(werkelijk,verwacht); }
async function geenRecht(q) {
    await db.exec('SAVEPOINT poging');
    await assert.rejects(db.exec(q), e=>e.code==='42501');
    await db.exec('ROLLBACK TO poging; RELEASE SAVEPOINT poging');
    aantal++;
}

try {
    await db.exec(lees('fixture.sql'));
    await db.exec("BEGIN; CREATE TABLE public.organization_members(organization_id uuid,user_id uuid,role text,status text);");
    await db.exec(lees('../../supabase/migrations/20270101121000_weekendmail.sql'));
    await db.exec("INSERT INTO public.organization_members VALUES ('"+org+"','"+eigenaar+"','Admin','active')");
    for (const rol of ['anon','authenticated']) {
        await db.exec('SET LOCAL ROLE '+rol);
        await geenRecht("SELECT public.mail_selectie('"+org+"','"+eigenaar+"')");
        await geenRecht("SELECT public.mail_inhoud('"+org+"','"+org+"','"+org+"')");
        await geenRecht('SELECT * FROM mail_intern.inhoud');
        await db.exec('RESET ROLE');
    }
    await db.exec('SET LOCAL ROLE service_role');
    await geenRecht('SELECT * FROM mail_intern.inhoud');

    await geenRecht("SELECT mail_intern.intrekken('"+org+"','"+eigenaar+"','"+org+"')");
    const functies=new Set(['mail_aanmelden','mail_afmelden','mail_bevestigingsbrief','mail_bevestig_via_link','mail_blokkeren','mail_selectie','mail_planning','mail_inplannen','mail_intrekken','mail_inhoud',
        'mail_pak','mail_check_brief','mail_boek_brief','mail_mag_verzenden']);
    globalThis.proefDb = {
        from:tabel=>({insert:async rij=>{
            eis(tabel,'cron_runs');
            logboek.push(rij);
            return {error:null};
        }}),
        auth:{getUser:async()=>({data:{user:gebruiker ? {id:gebruiker}:null},error:null})},
        rpc:(naam,argumenten)=>({abortSignal:async()=>{
            try {
                assert(functies.has(naam));
                const sleutels=Object.keys(argumenten);
                assert(sleutels.every(k=>/^p_[a-z_]+$/.test(k)));
                const args=sleutels.map((k,i)=>k+' => $'+(i+1)).join(',');
                const data=await waarde('public.'+naam+'('+args+')',
                    ...sleutels.map(k=>['p_regels','p_inhoud'].includes(k) ? JSON.stringify(argumenten[k]) : argumenten[k]));
                return {data,error:null};
            } catch (e) { fout++; console.error(naam,e.code); throw e; }
        }}),
    };
    // De echte SDK krijgt altijd lokale antwoorden. Er is geen netwerk- of vrijgavepad.
    globalThis.fetch=async (url,opties)=>{
        if(url!=='https://api.resend.com/emails' || opties.method!=='POST') {
            fout++;
            throw Error('Onverwacht verzoek');
        }
        const brief = JSON.parse(opties.body);
        const sleutel = new Headers(opties.headers).get('idempotency-key');
        eis(brief.to.length,1);
        assert(brief.to[0].endsWith('@example.invalid'));
        assert(sleutel && !postvak.some(b=>b.sleutel===sleutel));
        postvak.push({...brief,sleutel});
        return Response.json({id:randomUUID()});
    };
    const van='winkel@example.invalid', website='https://winkel.example.invalid';
    const basis='https://architect.invalid', adres='een@example.invalid', tweede='twee@example.invalid';
    const webhook=Buffer.from('lokale-bezorging-en-terugmelding');
    Object.assign(process.env,{
        HB_MAIL_BRUG:'aan',HB_MAIL_ORGANISATIE_ID:org,HB_MAIL_SLEUTEL:'brug'.repeat(12),
        HB_MAIL_PLANNING:'aan',HB_MAIL_TOKEN_SLEUTEL:'testkeuze'.repeat(6),HB_MAIL_VAN:van,HB_MAIL_WEBSITE:website,
        HB_MAIL_TERUG:'aan',HB_MAIL_WEBHOOK_SECRET:'whsec_'+webhook.toString('base64'),
        HB_MAIL_RESEND_API_KEY:'re_'+'proef'.repeat(6),RESEND_BASE_URL:'',
        HB_MAIL_BEVESTIGING:'aan',HB_MAIL_BEVESTIGINGSORIGIN:basis,CRON_SECRET:'cron'.repeat(10),
        HB_MAIL_TAAK:'uit',HB_MAIL_BRIEVEN_PER_MINUUT:'8',VERCEL_ENV:'production',
    });
    const extra = "export * from './src/lib/mailvoorkeur/ontvangst.ts'; export * from './src/lib/mailvoorkeur/planning.ts'; export * from './src/app/kantoor/week/mail/akkoord.ts';";
    const bundel=await build({
        stdin:{contents:`
            export {POST as ontvang} from './src/app/api/public-mailvoorkeur/route.ts';
            export {POST as bevestig} from './src/app/api/public-mailvoorkeur/bevestigen/route.ts';
            export {POST as retour} from './src/app/api/public-mailvoorkeur/terug/route.ts';
            export {GET as taak} from './src/app/api/cron/weekendmail/route.ts';
        `+extra,resolveDir:map},
        define:{'Date.now':'globalThis.proefklok'},absWorkingDir:map,platform:'node',format:'cjs',bundle:true,write:false,
        plugins:[{name:'proef',setup(b){
            b.onResolve({filter:/^(server-only|@\/lib\/supabase-server)$/},({path})=>({path,namespace:'proef'}));
            b.onLoad({filter:/.*/,namespace:'proef'},()=>({contents:'export const createServiceSupabase=()=>globalThis.proefDb;export const createServerSupabase=async()=>globalThis.proefDb;'}));
        }}],
    });
    const m={exports:{}};
    new Function('module','exports','require',bundel.outputFiles[0].text)(m,m.exports,createRequire(import.meta.url));
    const {ontvang,bevestig,retour,taak,formuliertekst,bekijkSelectie,keurCampagneGoed,voorstelTijd,tijdstip}=m.exports;
    const run=async (status=200)=>{
        const req=new Request(basis+'/api/cron/weekendmail',{headers:{authorization:'Bearer '+process.env.CRON_SECRET}});
        const res=await taak(req);
        eis(res.status,status);
        return await res.json();
    };
    const aanmelding=async email=>{
        const body=JSON.stringify({actie:'aanmelden',email,herkomst:'/winkel',specials:true,versie:3,tekst:formuliertekst(true)});
        const res=await ontvang(new Request(basis+'/api/public-mailvoorkeur',{method:'POST',
            headers:{'content-type':'application/json',authorization:'Bearer '+process.env.HB_MAIL_SLEUTEL},body}));
        eis(res.status,200);
    };
    await aanmelding(adres);
    await aanmelding(tweede);
    await run(404);
    eis(postvak.length,0);
    process.env.HB_MAIL_TAAK='aan';
    for (let nr=1;nr<=4;nr++) {
        eis(await run(),{ok:true,bevestiging:'overgedragen',campagne:'leeg'});
        eis(postvak.length,nr);
        const link=new URL(postvak.at(-1).text.split('\n\n')[3]);
        eis(link.origin,basis);
        const [doel,code]=link.hash.slice(1).split('.');
        const res=await bevestig(new Request(link.origin+link.pathname,{
            method:'POST',headers:{origin:basis,'content-type':'application/json'},body:JSON.stringify({doel,code}),
        }));
        eis(res.status,200);
    }
    const moment=voorstelTijd(Date.now());
    const invoer={org,gebruiker:eigenaar,moment,sluit:moment.slice(0,10)+'T10:00',
        brief:{onderwerp:'Smokerbox',tekst:'Dit is een oefening.'}};
    eis(await bekijkSelectie(invoer),null);
    await beheer(`SELECT mail_intern.eigenaar('${org}','${eigenaar}',true)`);
    const voorstel=await bekijkSelectie(invoer);
    eis(voorstel.aantal,2);
    eis(await keurCampagneGoed(invoer,voorstel.bewijs,false),null);
    const akkoord=await keurCampagneGoed(invoer,voorstel.bewijs,true);
    eis(akkoord.aantal,2);
    eis(await run(),{ok:true,bevestiging:'leeg',campagne:'leeg'});
    const bestand=postvak.find(b=>b.to[0]===tweede);
    const payload=JSON.stringify({type:'email.complained',data:{from:bestand.from,to:bestand.to,
        tags:Object.fromEntries(bestand.tags.map(t=>[t.name,t.value]))}});
    const id=randomUUID(), timestamp=String(Math.floor(Date.now()/1000));
    const signature=createHmac('sha256',webhook).update([id,timestamp,payload].join('.')).digest('base64');
    const feedback=await retour(new Request(basis+'/api/public-mailvoorkeur/terug',{
        method:'POST',headers:{'svix-id':id,'svix-timestamp':timestamp,'svix-signature':'v1,'+signature},
        body:payload,
    }));
    eis(feedback.status,200);
    // Alleen in deze geïsoleerde proef de twee klokken naar het verzendvenster verplaatsen.
    await beheer("UPDATE mail_intern.campagne SET akkoord_op=clock_timestamp()-interval '2 minutes', gepland_op=clock_timestamp()-interval '1 second'");
    globalThis.proefklok=()=>tijdstip(moment);
    eis((await run()).campagne,'overgedragen');
    eis((await run()).campagne,'leeg');
    eis(postvak.length,5);
    eis(postvak.at(-1).to,[adres]);
    assert(postvak.at(-1).text.includes(website+'/afmelden?token='));
    eis(logboek.length,7);
    for(const tekst of [adres,tweede,org,process.env.CRON_SECRET,process.env.HB_MAIL_RESEND_API_KEY]) {
        eis(JSON.stringify(logboek).includes(tekst),false);
    }
    eis(fout,0);
    await db.exec('ROLLBACK');
    eis(await waarde("to_regclass('mail_intern.campagne')"),null);
    console.log('Geslaagd. '+aantal+' controles. Vier bevestigingen, één campagnebericht in geheugen en één tijdige blokkade.');
} catch(e) {
    console.error('Controle gestopt bij proef '+aantal+'. Geen externe verzoeken.');
    process.exitCode=1;
} finally {
    delete globalThis.proefklok;
    await db.close();
}
